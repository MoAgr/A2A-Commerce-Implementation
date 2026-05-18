/**
 * Manually invokes autoRelease(tradeId) on the ReputationGatedEscrow contract.
 *
 * Use this when the seller has delivered but the buyer has not confirmed within
 * the 15-minute window (SPEC §5.5, OQ-5). autoRelease settles the trade at
 * score=0 and releases funds to the seller.
 *
 * Usage:
 *   pnpm tsx scripts/auto-release.ts <tradeId>
 *
 * Reads .demo-state.json for the escrow address and buyer wallet key.
 * Requires RPC_URL in .env (or environment).
 */

import { config } from "dotenv";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import * as path from "path";
import {
  createPublicClient,
  createWalletClient,
  http,
  type Address,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";

// Minimal ABI — only the two functions this script calls
const escrowAbi = [
  {
    name: "isAutoReleasable",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "tradeId", type: "uint256" }],
    outputs: [{ type: "bool" }],
  },
  {
    name: "autoRelease",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [{ name: "tradeId", type: "uint256" }],
    outputs: [],
  },
] as const;

config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");

// ── Args ──────────────────────────────────────────────────────────────────────

const tradeIdArg = process.argv[2];
if (!tradeIdArg || isNaN(Number(tradeIdArg))) {
  console.error("Usage: pnpm tsx scripts/auto-release.ts <tradeId>");
  process.exit(1);
}
const tradeId = BigInt(tradeIdArg);

// ── Load state ────────────────────────────────────────────────────────────────

const statePath = path.join(REPO_ROOT, ".demo-state.json");
let state: { escrow: string; agents: { buyer: { privateKey: string } } };
try {
  state = JSON.parse(readFileSync(statePath, "utf-8")) as typeof state;
} catch {
  console.error("Error: .demo-state.json not found. Run 'pnpm seed' first.");
  process.exit(1);
}

const escrowAddress = state.escrow as Address;
const buyerKey = state.agents.buyer.privateKey as `0x${string}`;

// ── Clients ───────────────────────────────────────────────────────────────────

const RPC_URL = process.env["RPC_URL"];
if (!RPC_URL) {
  console.error("Error: RPC_URL not set in environment.");
  process.exit(1);
}

const account = privateKeyToAccount(buyerKey);
const publicClient = createPublicClient({ chain: baseSepolia, transport: http(RPC_URL) });
const walletClient = createWalletClient({ account, chain: baseSepolia, transport: http(RPC_URL) });

// ── Guard: check isAutoReleasable ─────────────────────────────────────────────

console.log(`Checking trade ${tradeId} on ${escrowAddress}…`);

const releasable = await publicClient.readContract({
  address: escrowAddress,
  abi: escrowAbi,
  functionName: "isAutoReleasable",
  args: [tradeId],
});

if (!releasable) {
  console.error(
    `Trade ${tradeId} is not auto-releasable. ` +
    `The seller has not delivered, the 15-minute window has not elapsed, ` +
    `or the trade is already settled.`
  );
  process.exit(1);
}

// ── Execute autoRelease ───────────────────────────────────────────────────────

console.log(`Calling autoRelease(${tradeId})…`);

const txHash = await walletClient.writeContract({
  address: escrowAddress,
  abi: escrowAbi,
  functionName: "autoRelease",
  args: [tradeId],
});

console.log(`Transaction submitted: ${txHash}`);
console.log("Waiting for confirmation…");

const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });

if (receipt.status === "success") {
  console.log(`autoRelease confirmed in block ${receipt.blockNumber}.`);
  console.log(`Basescan: https://sepolia.basescan.org/tx/${txHash}`);
} else {
  console.error(`Transaction reverted. Hash: ${txHash}`);
  process.exit(1);
}

// NatSpec equivalent: autoRelease triggers if deadline elapsed and buyer has not confirmed
