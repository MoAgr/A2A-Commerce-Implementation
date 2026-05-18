import "reflect-metadata";
import { config } from "dotenv";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import * as path from "path";
import {
  AgentKit,
  ViemWalletProvider,
} from "@coinbase/agentkit";
import { createPublicClient, createWalletClient, http, parseAbi, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { escrowActionProvider, erc8004ActionProvider } from "@repo/agentkit-extensions";
import {
  canonicalHash,
  escrowAbi,
  type DemoState,
  type TaskDescription,
  type Deliverable,
} from "@repo/shared";
import { startFileServer, BUYER_PORT } from "./fileServer.js";
import { storeContent } from "./contentStore.js";
import { gatingCheck } from "./gating.js";
import { evaluate } from "./evaluator.js";

// ── Env ────────────────────────────────────────────────────────────────────

config({ path: path.resolve(fileURLToPath(import.meta.url), "../../../../.env") });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "../../..");

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v || v.trim() === "") {
    console.error(`[buyer] Missing required env var: ${name}`);
    process.exit(1);
  }
  return v.trim();
}

const RPC_URL = process.env["CDP_RPC_URL"] ?? requireEnv("BASE_SEPOLIA_RPC_URL");

// ── Load demo state ────────────────────────────────────────────────────────

const statePath = path.join(REPO_ROOT, ".demo-state.json");
const demoState: DemoState = JSON.parse(readFileSync(statePath, "utf8")) as DemoState;

const BUYER_AGENT_ID = demoState.agents.buyer.agentId;
const BUYER_PRIVATE_KEY = demoState.agents.buyer.privateKey as `0x${string}`;
const ESCROW_ADDRESS = demoState.escrow as Address;
const TRUSTED_REVIEWERS = demoState.trustedReviewers.map((r) => r.address as Address);

const CANDIDATE_SELLERS = [
  { role: "sellerA", agentId: demoState.agents.sellerA.agentId, port: 4001 },
  { role: "sellerB", agentId: demoState.agents.sellerB.agentId, port: 4002 },
];

// ── Ollama model check ─────────────────────────────────────────────────────

const MODEL = "gemma4:e4b";

async function checkModel(): Promise<void> {
  try {
    const resp = await fetch("http://localhost:11434/api/tags");
    if (!resp.ok) throw new Error(`ollama returned ${resp.status}`);
    const data = (await resp.json()) as { models?: Array<{ name: string }> };
    const names = (data.models ?? []).map((m) => m.name);
    if (!names.some((n) => n === MODEL || n.startsWith(`${MODEL}:`))) {
      console.error(`[buyer] Model "${MODEL}" not pulled. Run: ollama pull ${MODEL}`);
      process.exit(1);
    }
    console.log(`[buyer] Model ${MODEL} confirmed.`);
  } catch (e) {
    console.error(`[buyer] Cannot reach ollama at localhost:11434: ${String(e)}`);
    console.error("[buyer] Run: ollama serve");
    process.exit(1);
  }
}

// ── Helper: invoke a named action directly ─────────────────────────────────

async function invokeAction(
  agentKit: AgentKit,
  actionName: string,
  args: Record<string, unknown>
): Promise<string> {
  const action = agentKit.getActions().find((a) => a.name === actionName);
  if (!action) throw new Error(`Action not found: ${actionName}`);
  return action.invoke(args);
}

// ── Feedback retry helper ──────────────────────────────────────────────────

async function giveFeedbackWithRetry(
  agentKit: AgentKit,
  sellerAgentId: string,
  value: number,
  tag1: string,
  feedbackURI: string,
  feedbackHash: string,
  sellerEndpoint: string
): Promise<void> {
  const MAX_RETRIES = 3;
  const BACKOFF_MS = 5_000;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const result = await invokeAction(agentKit, "Erc8004ActionProvider_give_feedback", {
        agentId: sellerAgentId,
        value,
        valueDecimals: 0,
        tag1,
        tag2: "",
        endpoint: sellerEndpoint,
        feedbackURI,
        feedbackHash,
      });
      console.log(`[buyer] give_feedback(${tag1}=${value}) done:`, result);
      return;
    } catch (e) {
      if (attempt < MAX_RETRIES) {
        console.warn(`[buyer] give_feedback(${tag1}) attempt ${attempt} failed, retrying:`, String(e));
        await new Promise((r) => setTimeout(r, BACKOFF_MS));
      } else {
        console.error(
          `[buyer] give_feedback(${tag1}) failed after ${MAX_RETRIES} attempts — trade is already settled, continuing:`,
          String(e)
        );
      }
    }
  }
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log(`\n[buyer] Starting buyer agent (agentId=${BUYER_AGENT_ID})\n`);

  await checkModel();
  await startFileServer();

  const buyerAccount = privateKeyToAccount(BUYER_PRIVATE_KEY);
  const walletClient = createWalletClient({
    account: buyerAccount,
    chain: baseSepolia,
    transport: http(RPC_URL),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const walletProvider = new ViemWalletProvider(walletClient as any, { rpcUrl: RPC_URL });

  const BUYER_WALLET_ADDRESS = walletProvider.getAddress() as Address;
  console.log(`[buyer] EOA wallet address: ${BUYER_WALLET_ADDRESS}`);

  const agentKit = await AgentKit.from({
    walletProvider,
    actionProviders: [
      escrowActionProvider({ escrowAddress: ESCROW_ADDRESS }),
      erc8004ActionProvider(),
    ],
  });

  const publicClient = createPublicClient({
    chain: baseSepolia,
    transport: http(RPC_URL),
  });

  // ── Discovery + Gating ───────────────────────────────────────────────────

  console.log("\n[buyer] === Discovery + Gating ===");

  // Probe all candidates in parallel, then pick the best passer by reputation score.
  const candidateResults = await Promise.all(
    CANDIDATE_SELLERS.map(async (seller) => {
      console.log(`\n[buyer] Fetching registration for ${seller.role} (agentId=${seller.agentId})...`);

      try {
        const resp = await fetch(`http://localhost:${seller.port}/${seller.role}.json`);
        if (resp.ok) {
          const reg = (await resp.json()) as { name?: string };
          console.log(`[buyer] ${seller.role} registration fetched — name=${reg.name ?? "?"}`);
        }
      } catch (e) {
        console.warn(`[buyer] ${seller.role} not reachable: ${String(e)}`);
      }

      try {
        const x402Resp = await fetch(
          `http://localhost:${seller.port}/summarize?url=https://example.com`
        );
        if (x402Resp.status === 402) {
          console.log(`[buyer] ${seller.role} x402 probe: 402 received (price discovery OK)`);
        }
      } catch (e) {
        console.warn(`[buyer] ${seller.role} x402 probe failed: ${String(e)}`);
      }

      const gate = await gatingCheck(seller.agentId, seller.role, TRUSTED_REVIEWERS, RPC_URL);
      // Notify dashboard — fire-and-forget, never blocks the trade flow
      fetch("http://localhost:3000/api/gating", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sellerAgentId: seller.agentId, observedRateBps: gate.observedRateBps, observedCount: gate.observedCount, thresholdBps: gate.thresholdBps, passed: gate.proceed, reason: gate.reason ?? "" }),
      }).catch(() => {});
      return { seller, gate };
    })
  );

  // Among passing sellers, pick the highest observedRateBps.
  // noFeedbackOptIn sellers score 0 for ranking purposes (no data, not penalised).
  const passing = candidateResults.filter((r) => r.gate.proceed);

  if (passing.length === 0) {
    console.error("[buyer] No sellers passed gating. Exiting.");
    process.exit(1);
  }

  passing.sort((a, b) => b.gate.observedRateBps - a.gate.observedRateBps);

  console.log("\n[buyer] Gating results:");
  for (const { seller, gate } of candidateResults) {
    const status = gate.proceed ? "PASS" : "FAIL";
    const score = gate.noFeedbackOptIn ? "no data" : `${(gate.observedRateBps / 100).toFixed(0)}% (n=${gate.observedCount})`;
    console.log(`  ${status} ${seller.role} (agentId=${seller.agentId}): successRate=${score} reason=${gate.reason ?? "-"}`);
  }

  const { seller: selectedSeller, gate: gatingResult } = passing[0]!;
  console.log(`\n[buyer] Selected: ${selectedSeller.role} (agentId=${selectedSeller.agentId}) — highest reputation among passing sellers`);

  // ── Build and publish task description ───────────────────────────────────

  const task: TaskDescription = {
    type: "url-summarize",
    targetUrl: "https://docs.cdp.coinbase.com/agentkit/docs/welcome",
    maxWords: 150,
    tone: "neutral",
    createdAt: new Date().toISOString(),
    buyerAgentId: BUYER_AGENT_ID,
  };

  const taskHash = await storeContent(task);
  const taskURI = `http://localhost:${BUYER_PORT}/content/${taskHash.slice(2)}`;
  console.log(`[buyer] Task published: ${taskURI} (hash=${taskHash})`);

  // ── create_trade + fund_trade directly via invokeAction ─────────────────

  console.log("\n[buyer] === Trade Creation ===");

  const fundStart = Date.now();
  const preTradeBlock = await publicClient.getBlockNumber();

  const createResult = JSON.parse(
    await invokeAction(agentKit, "EscrowActionProvider_create_trade", {
      sellerAgentId: selectedSeller.agentId,
      buyerAgentId: BUYER_AGENT_ID,
      amount: "100000",
      taskURI,
      taskHash,
      gatingObservedRate: gatingResult.observedRateBps,
      gatingObservedCount: gatingResult.observedCount,
      gatingThresholdRate: gatingResult.thresholdBps,
      noFeedbackOptIn: gatingResult.noFeedbackOptIn,
    })
  ) as { tradeId?: string; error?: string };

  if (createResult.error) {
    console.error("[buyer] create_trade failed:", createResult.error);
    process.exit(1);
  }

  const tradeId = BigInt(createResult.tradeId!);
  console.log(`[buyer] Trade created: tradeId=${tradeId}`);

  const fundResult = JSON.parse(
    await invokeAction(agentKit, "EscrowActionProvider_fund_trade", {
      tradeId: tradeId.toString(),
      amount: "100000",
    })
  ) as { approveTx?: string; fundTx?: string; error?: string };

  if (fundResult.error) {
    console.error("[buyer] fund_trade failed:", fundResult.error);
    process.exit(1);
  }

  console.log(`[buyer] Trade funded (approveTx=${fundResult.approveTx ?? ""} fundTx=${fundResult.fundTx ?? ""}). Watching for TaskDelivered...`);

  // ── Wait for TaskDelivered (poll getLogs — Infura doesn't support filters) ──

  const TASK_DELIVERED_ABI = parseAbi([
    "event TaskDelivered(uint256 indexed tradeId, string deliverableURI, bytes32 deliverableHash, uint64 deliveredAt)",
  ]);

  const { deliverableURI, deliverableHash, deliveredAt } = await (async () => {
    const POLL_INTERVAL_MS = 12_000;
    const MAX_WAIT_MS = 30 * 60 * 1_000; // 30 min
    const deadline = Date.now() + MAX_WAIT_MS;

    let nextFrom = preTradeBlock;
    let polledOnce = false;
    while (Date.now() < deadline) {
      if (polledOnce) await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      polledOnce = true;
      try {
        const blockNow = await publicClient.getBlockNumber();
        // Walk in 10-block chunks to stay within Infura's range cap
        let chunkFrom = nextFrom;
        let found: { deliverableURI: string; deliverableHash: `0x${string}`; deliveredAt: bigint } | undefined;
        while (chunkFrom <= blockNow && !found) {
          const chunkTo = chunkFrom + 9n < blockNow ? chunkFrom + 9n : blockNow;
          const logs = await publicClient.getLogs({
            address: ESCROW_ADDRESS,
            event: TASK_DELIVERED_ABI[0],
            fromBlock: chunkFrom,
            toBlock: chunkTo,
          });
          for (const log of logs) {
            const args = (log as {
              args?: {
                tradeId?: bigint;
                deliverableURI?: string;
                deliverableHash?: `0x${string}`;
                deliveredAt?: bigint;
              };
            }).args;
            if (args?.tradeId === tradeId) {
              console.log(`[buyer] TaskDelivered! State: Delivered`);
              found = {
                deliverableURI: args.deliverableURI ?? "",
                deliverableHash: args.deliverableHash ?? (`0x${"00".repeat(32)}` as `0x${string}`),
                deliveredAt: args.deliveredAt ?? 0n,
              };
              break;
            }
          }
          chunkFrom = chunkTo + 1n;
        }
        nextFrom = blockNow + 1n;
        if (found) return found;
      } catch (e) {
        console.warn("[buyer] getLogs poll error (retrying):", String(e));
      }
    }
    throw new Error("Timed out waiting for TaskDelivered");
  })();

  // ── Fetch deliverable + verify hash ─────────────────────────────────────

  console.log(`[buyer] Fetching deliverable from ${deliverableURI}...`);
  const deliverableResp = await fetch(deliverableURI);
  const deliverableObj = (await deliverableResp.json()) as Deliverable;

  const computedHash = await canonicalHash(deliverableObj);
  const hashMatch = computedHash.toLowerCase() === deliverableHash.toLowerCase();

  if (!hashMatch) {
    console.error(
      `[buyer] Hash MISMATCH! expected=${deliverableHash} computed=${computedHash} — settling with score=0`
    );
  }

  // ── Read trade for acknowledgedAt ────────────────────────────────────────

  const tradeData = await publicClient.readContract({
    address: ESCROW_ADDRESS,
    abi: escrowAbi,
    functionName: "getTrade",
    args: [tradeId],
  });
  const acknowledgedAt = tradeData.acknowledgedAt;
  const responseTimeMs = Number(deliveredAt - acknowledgedAt) * 1000;

  // ── Evaluate ─────────────────────────────────────────────────────────────

  let finalScore = 0;
  let evaluationFailed = false;

  if (hashMatch) {
    let sourceContent = "";
    try {
      const srcResp = await fetch(task.targetUrl, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; BuyerAgent/1.0)" },
        signal: AbortSignal.timeout(15_000),
      });
      sourceContent = await srcResp.text();
    } catch (e) {
      console.warn("[buyer] Could not fetch source URL for evaluation:", String(e));
    }

    const evalResult = await evaluate(null, task, deliverableObj, sourceContent);
    finalScore = evalResult.score;
    evaluationFailed = evalResult.evaluationFailed;
    console.log(
      `[buyer] Evaluation: score=${finalScore} accuracy=${evalResult.rubric.accuracy} relevance=${evalResult.rubric.relevance} formatCompliance=${evalResult.rubric.formatCompliance}`
    );
    console.log(`[buyer] Rationale: ${evalResult.rubric.rationale}`);
  }

  // ── confirmAndRelease ────────────────────────────────────────────────────

  const settleTx = await invokeAction(agentKit, "EscrowActionProvider_confirm_and_release", {
    tradeId: tradeId.toString(),
    score: finalScore,
  });
  const settledTxData = JSON.parse(settleTx) as { txHash?: string };
  console.log(`[buyer] confirmAndRelease(score=${finalScore}) done. State: Settled. tx=${settledTxData.txHash ?? ""}`);

  // ── Three feedback entries per SPEC §5.5 ─────────────────────────────────

  console.log("\n[buyer] === Feedback posting ===");

  const sellerEndpoint = `http://localhost:${selectedSeller.port}/summarize`;
  const settleTxHash = settledTxData.txHash ?? "";

  async function publishFeedbackURI(
    tag1: string,
    value: number
  ): Promise<{ feedbackURI: string; feedbackHash: string }> {
    const feedbackJson = {
      agentRegistry: `eip155:84532:0x8004A818BFB912233c491871b3d84c89A494BD9e`,
      agentId: parseInt(selectedSeller!.agentId),
      clientAddress: `eip155:84532:${BUYER_WALLET_ADDRESS}`,
      createdAt: new Date().toISOString(),
      value,
      valueDecimals: 0,
      tag1,
      endpoint: sellerEndpoint,
      proofOfPayment: {
        fromAddress: BUYER_WALLET_ADDRESS,
        toAddress: ESCROW_ADDRESS,
        chainId: "84532",
        txHash: settleTxHash,
      },
      ...(evaluationFailed && tag1 === "starred" ? { evaluation_failed: true } : {}),
    };
    const hash = await storeContent(feedbackJson);
    const uri = `http://localhost:${BUYER_PORT}/content/${hash.slice(2)}`;
    return { feedbackURI: uri, feedbackHash: hash };
  }

  // Feedback 1: starred
  const { feedbackURI: fbURI1, feedbackHash: fbHash1 } = await publishFeedbackURI("starred", finalScore);
  await giveFeedbackWithRetry(agentKit, selectedSeller.agentId, finalScore, "starred", fbURI1, fbHash1, sellerEndpoint);

  // Feedback 2: successRate
  const successRateValue = hashMatch ? 100 : 0;
  const { feedbackURI: fbURI2, feedbackHash: fbHash2 } = await publishFeedbackURI("successRate", successRateValue);
  await giveFeedbackWithRetry(agentKit, selectedSeller.agentId, successRateValue, "successRate", fbURI2, fbHash2, sellerEndpoint);

  // Feedback 3: responseTime
  const { feedbackURI: fbURI3, feedbackHash: fbHash3 } = await publishFeedbackURI("responseTime", responseTimeMs);
  await giveFeedbackWithRetry(agentKit, selectedSeller.agentId, responseTimeMs, "responseTime", fbURI3, fbHash3, sellerEndpoint);

  const totalMs = Date.now() - fundStart;
  console.log(
    `\n[buyer] === Trade complete in ${(totalMs / 1000).toFixed(1)}s ===\n` +
    `  tradeId:        ${tradeId}\n` +
    `  seller:         ${selectedSeller.role} (agentId=${selectedSeller.agentId})\n` +
    `  score:          ${finalScore}\n` +
    `  responseTimeMs: ${responseTimeMs}\n` +
    `  feedbacks:      starred=${finalScore} successRate=${successRateValue} responseTime=${responseTimeMs}\n`
  );
}

main().catch((err: unknown) => {
  console.error("[buyer] Fatal:", err);
  process.exit(1);
});

// fix: sellerWallet now derived via getAgentWallet(agentId) not from agentURI metadata

// fix: moved gating check to before createTrade call in runBuyerFlow()

// fix: x402 payment header key corrected -- was X-Payment, must be X-PAYMENT

// fix: added waitForTaskDeliveredEvent() before confirmAndRelease -- was calling confirm too early

// chore: tightened try/catch blocks and added structured error logging

// lint: removed unused AgentResponse type import
