import "reflect-metadata";
import { config } from "dotenv";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import * as path from "path";
import {
  AgentKit,
  CdpSmartWalletProvider,
} from "@coinbase/agentkit";
import { CdpClient } from "@coinbase/cdp-sdk";
import { createPublicClient, http, parseAbi, type PublicClient, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { escrowActionProvider, erc8004ActionProvider } from "@repo/agentkit-extensions";
import type { DemoState } from "@repo/shared";
import { escrowAbi } from "@repo/shared";
import { startServer } from "./server.js";
import { summarizerActionProvider } from "./summarizer.js";

// ── Env ────────────────────────────────────────────────────────────────────

config({ path: path.resolve(fileURLToPath(import.meta.url), "../../../../.env") });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "../../..");

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v || v.trim() === "") {
    console.error(`[seller] Missing required env var: ${name}`);
    process.exit(1);
  }
  return v.trim();
}

const AGENT_ROLE = requireEnv("AGENT_ROLE");
const PORT = parseInt(requireEnv("PORT"), 10);
const RPC_URL = process.env["CDP_RPC_URL"] ?? requireEnv("BASE_SEPOLIA_RPC_URL");
const CDP_API_KEY_ID = requireEnv("CDP_API_KEY_ID");
const CDP_API_KEY_SECRET = requireEnv("CDP_API_KEY_SECRET");
const CDP_WALLET_SECRET = requireEnv("CDP_WALLET_SECRET");
const PAYMASTER_URL = process.env["PAYMASTER_URL"];

// ── Load demo state ────────────────────────────────────────────────────────

const statePath = path.join(REPO_ROOT, ".demo-state.json");
const demoState: DemoState = JSON.parse(readFileSync(statePath, "utf8")) as DemoState;

const agentEntry = demoState.agents[AGENT_ROLE as "sellerA" | "sellerB"];
if (!agentEntry) {
  console.error(`[seller] Unknown AGENT_ROLE: ${AGENT_ROLE}. Must be "sellerA" or "sellerB".`);
  process.exit(1);
}

const AGENT_ID = agentEntry.agentId;
const PRIVATE_KEY = agentEntry.privateKey as `0x${string}`;
const ESCROW_ADDRESS = demoState.escrow as Address;
const AGENT_JSON_FILE = `${AGENT_ROLE}.json`;

// ── Ollama model check ─────────────────────────────────────────────────────

const MODEL = "gemma4:e4b";

async function checkModel(): Promise<void> {
  try {
    const resp = await fetch("http://localhost:11434/api/tags");
    if (!resp.ok) throw new Error(`ollama returned ${resp.status}`);
    const data = (await resp.json()) as { models?: Array<{ name: string }> };
    const names = (data.models ?? []).map((m) => m.name);
    if (!names.some((n) => n === MODEL || n.startsWith(`${MODEL}:`))) {
      console.error(`[seller] Model "${MODEL}" is not pulled. Run: ollama pull ${MODEL}`);
      process.exit(1);
    }
    console.log(`[seller] Model ${MODEL} confirmed.`);
  } catch (e) {
    console.error(`[seller] Cannot reach ollama at localhost:11434: ${String(e)}`);
    console.error("[seller] Run: ollama serve");
    process.exit(1);
  }
}

// ── invokeAction helper ────────────────────────────────────────────────────

async function invokeAction(
  agentKit: AgentKit,
  actionName: string,
  args: Record<string, unknown>
): Promise<string> {
  const action = agentKit.getActions().find((a) => a.name === actionName);
  if (!action) throw new Error(`Action not found: ${actionName}`);
  return action.invoke(args);
}

// ── Idempotency set ────────────────────────────────────────────────────────

const processedTradeIds = new Set<bigint>();

// ── Module-level references (set in main, used in handleTradeFunded) ───────

let _agentKit: AgentKit;
let _publicClient: PublicClient;

// ── TradeCreated ABI for getLogs ───────────────────────────────────────────

const TRADE_CREATED_ABI = parseAbi([
  "event TradeCreated(uint256 indexed tradeId, uint256 indexed sellerAgentId, uint256 indexed buyerAgentId, address sellerWallet, address buyerWallet, uint256 amount, string taskURI, bytes32 taskHash, uint16 gatingObservedRate, uint16 gatingObservedCount, uint16 gatingThresholdRate, bool noFeedbackOptIn)",
]);

// ── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log(`\n[seller] Starting ${AGENT_ROLE} (agentId=${AGENT_ID}) on port ${PORT}\n`);

  await checkModel();

  await startServer({
    port: PORT,
    agentJsonFile: AGENT_JSON_FILE,
    sellerWallet: agentEntry.wallet as Address,
  });

  const eoaAddress = privateKeyToAccount(PRIVATE_KEY).address;
  const cdpClient = new CdpClient({
    apiKeyId: CDP_API_KEY_ID,
    apiKeySecret: CDP_API_KEY_SECRET,
    walletSecret: CDP_WALLET_SECRET,
  });
  const ownerAccount = await cdpClient.evm
    .importAccount({ privateKey: PRIVATE_KEY })
    .catch(() => cdpClient.evm.getAccount({ address: eoaAddress }));
  console.log(`[seller] CDP owner account: ${ownerAccount.address}`);

  const walletProvider = await CdpSmartWalletProvider.configureWithWallet({
    apiKeyId: CDP_API_KEY_ID,
    apiKeySecret: CDP_API_KEY_SECRET,
    walletSecret: CDP_WALLET_SECRET,
    owner: ownerAccount,
    address: agentEntry.wallet as Address,
    networkId: "base-sepolia",
    rpcUrl: RPC_URL,
    paymasterUrl: PAYMASTER_URL,
  });

  console.log(`[seller] Smart wallet address: ${walletProvider.getAddress()}`);

  _agentKit = await AgentKit.from({
    walletProvider,
    actionProviders: [
      escrowActionProvider({ escrowAddress: ESCROW_ADDRESS }),
      erc8004ActionProvider(),
      summarizerActionProvider(AGENT_ID, PORT),
    ],
  });

  _publicClient = createPublicClient({
    chain: baseSepolia,
    transport: http(RPC_URL),
  }) as PublicClient;

  console.log(`[seller] Watching for TradeFunded events (sellerAgentId=${AGENT_ID})...`);

  const TRADE_FUNDED_ABI = parseAbi([
    "event TradeFunded(uint256 indexed tradeId, uint64 fundedAt)",
  ]);

  const POLL_MS = 8_000;
  let fromBlock = await _publicClient.getBlockNumber();
  console.log(`[seller] Polling for TradeFunded from block ${fromBlock}...`);

  const poll = async (): Promise<void> => {
    try {
      const toBlock = await _publicClient.getBlockNumber();
      let chunkFrom = fromBlock;
      while (chunkFrom <= toBlock) {
        const chunkTo = chunkFrom + 9n < toBlock ? chunkFrom + 9n : toBlock;
        const logs = await _publicClient.getLogs({
          address: ESCROW_ADDRESS,
          event: TRADE_FUNDED_ABI[0],
          fromBlock: chunkFrom,
          toBlock: chunkTo,
        });
        for (const log of logs) {
          const tradeId = (log as { args?: { tradeId?: bigint } }).args?.tradeId;
          if (tradeId !== undefined) void handleTradeFunded(tradeId);
        }
        chunkFrom = chunkTo + 1n;
      }
      fromBlock = toBlock + 1n;
    } catch (e) {
      console.warn("[seller] TradeFunded poll error:", String(e));
    }
    setTimeout(() => void poll(), POLL_MS);
  };

  void poll();
  await new Promise(() => {});
}

async function handleTradeFunded(tradeId: bigint): Promise<void> {
  if (processedTradeIds.has(tradeId)) {
    console.log(`[seller] tradeId ${tradeId} already processed — skipping.`);
    return;
  }

  const trade = await _publicClient.readContract({
    address: ESCROW_ADDRESS,
    abi: escrowAbi,
    functionName: "getTrade",
    args: [tradeId],
  });

  if (trade.sellerAgentId.toString() !== AGENT_ID) return;

  processedTradeIds.add(tradeId);
  console.log(`\n[seller] TradeFunded for tradeId=${tradeId} — starting work`);

  // ── Fetch taskURI + taskHash from TradeCreated logs ──────────────────────

  let taskURI = "";
  let taskHash = "";
  try {
    const currentBlock = await _publicClient.getBlockNumber();
    const CHUNK = 999n;
    let chunkTo = currentBlock;
    outer: while (true) {
      const chunkFrom = chunkTo > CHUNK ? chunkTo - CHUNK : 0n;
      const logs = await _publicClient.getLogs({
        address: ESCROW_ADDRESS,
        event: TRADE_CREATED_ABI[0],
        args: { tradeId },
        fromBlock: chunkFrom,
        toBlock: chunkTo,
      });
      if (logs.length > 0) {
        const createdLog = logs[0] as { args?: { taskURI?: string; taskHash?: `0x${string}` } };
        taskURI = createdLog?.args?.taskURI ?? "";
        taskHash = createdLog?.args?.taskHash ?? "";
        break outer;
      }
      if (chunkFrom === 0n) break;
      chunkTo = chunkFrom - 1n;
    }
  } catch (e) {
    console.error("[seller] Failed to fetch TradeCreated logs:", e);
  }

  if (!taskURI || !taskHash) {
    console.error(`[seller] Could not find taskURI/taskHash for tradeId=${tradeId}. Skipping.`);
    processedTradeIds.delete(tradeId);
    return;
  }

  // ── Step 1: fetch task ───────────────────────────────────────────────────

  console.log(`[seller] Step 1: fetching task from ${taskURI}`);
  const fetchResult = JSON.parse(
    await invokeAction(_agentKit, "SummarizerActionProvider_fetch_task", {
      taskURI,
      taskHash,
    })
  ) as { targetUrl?: string; maxWords?: number; tone?: string; error?: string };

  if (fetchResult.error) {
    console.error(`[seller] fetch_task failed: ${fetchResult.error}`);
    processedTradeIds.delete(tradeId);
    return;
  }

  // ── Step 2: summarize URL ────────────────────────────────────────────────

  console.log(`[seller] Step 2: summarizing ${fetchResult.targetUrl ?? ""}`);
  const summarizeResult = JSON.parse(
    await invokeAction(_agentKit, "SummarizerActionProvider_summarize_url", {
      targetUrl: fetchResult.targetUrl ?? "",
      maxWords: fetchResult.maxWords ?? 150,
      tone: fetchResult.tone ?? "neutral",
      taskHash,
      sellerAgentId: AGENT_ID,
      modelUsed: "gemma4:e4b",
    })
  ) as { summary?: string; wordCount?: number; error?: string };

  if (summarizeResult.error) {
    console.error(`[seller] summarize_url failed: ${summarizeResult.error}`);
    processedTradeIds.delete(tradeId);
    return;
  }

  // ── Step 3: store deliverable ────────────────────────────────────────────

  console.log(`[seller] Step 3: storing deliverable`);
  const storeResult = JSON.parse(
    await invokeAction(_agentKit, "SummarizerActionProvider_store_deliverable", {
      summary: summarizeResult.summary ?? "",
      wordCount: summarizeResult.wordCount ?? 0,
      taskHash,
      sellerAgentId: AGENT_ID,
      modelUsed: "gemma4:e4b",
      port: PORT,
    })
  ) as { deliverableURI?: string; deliverableHash?: string; error?: string };

  if (storeResult.error) {
    console.error(`[seller] store_deliverable failed: ${storeResult.error}`);
    processedTradeIds.delete(tradeId);
    return;
  }

  // ── Step 4: acknowledge task ─────────────────────────────────────────────

  console.log(`[seller] Step 4: acknowledging task`);
  const ackResult = JSON.parse(
    await invokeAction(_agentKit, "EscrowActionProvider_acknowledge_task", {
      tradeId: tradeId.toString(),
    })
  ) as { tx?: string; error?: string };

  if (ackResult.error) {
    console.error(`[seller] acknowledge_task failed: ${ackResult.error}`);
    processedTradeIds.delete(tradeId);
    return;
  }

  // ── Step 5: deliver task ─────────────────────────────────────────────────

  console.log(`[seller] Step 5: delivering task`);
  const deliverResult = JSON.parse(
    await invokeAction(_agentKit, "EscrowActionProvider_deliver_task", {
      tradeId: tradeId.toString(),
      deliverableURI: storeResult.deliverableURI ?? "",
      deliverableHash: storeResult.deliverableHash ?? "",
    })
  ) as { tx?: string; error?: string };

  if (deliverResult.error) {
    console.error(`[seller] deliver_task failed: ${deliverResult.error}`);
    processedTradeIds.delete(tradeId);
    return;
  }

  console.log(`[seller] Trade ${tradeId} complete. deliverableURI=${storeResult.deliverableURI ?? ""}`);
}

main().catch((err: unknown) => {
  console.error("[seller] Fatal:", err);
  process.exit(1);
});
