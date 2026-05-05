/**
 * Phase 4 seed script — deploys the escrow and seeds all on-chain state.
 *
 * Steps:
 *   1. Write agent registration JSON files (templates already on disk; agentIds patched in after step 3)
 *   2. Deploy ReputationGatedEscrow via forge script (simulation → confirm → broadcast)
 *   3. Mint 3 agent NFTs via IdentityRegistry.register()
 *   4. Create CDP smart wallets; bind via setAgentWallet (EIP-712, primaryType "AgentWalletSet")
 *   5. Generate + fund 5 reviewer EOAs; post seed feedback sequentially
 *   6. Verify on-chain state; atomically write .demo-state.json
 *
 * Run:  pnpm seed
 * Reset: pnpm reset && pnpm seed
 */

import { config } from "dotenv";
import { execSync } from "child_process";
import { writeFileSync, renameSync, existsSync, mkdirSync, readFileSync, unlinkSync } from "fs";
import { fileURLToPath } from "url";
import * as path from "path";
import * as readline from "readline";
import {
  createPublicClient,
  createWalletClient,
  http,
  parseEther,
  parseAbi,
  encodeAbiParameters,
  keccak256,
  concat,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount, sign } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { CdpClient } from "@coinbase/cdp-sdk";

// ── Constants ──────────────────────────────────────────────────────────────

const IDENTITY_REGISTRY = "0x8004A818BFB912233c491871b3d84c89A494BD9e" as Address;
const REPUTATION_REGISTRY = "0x8004B663056A597Dffe9eCcC1965A193B7388713" as Address;
// Coinbase Smart Wallet factory — deterministic address across all chains.
const COINBASE_SW_FACTORY = "0xBA5ED110eFDBa3D005bfC882d75358ACBbB85842" as Address;
const COINBASE_SW_FACTORY_ABI = parseAbi([
  "function createAccount(bytes[] calldata owners, uint256 nonce) payable returns (address account)",
]);

const IDENTITY_ABI = parseAbi([
  "function register(string calldata agentURI) external returns (uint256 agentId)",
  "function setAgentWallet(uint256 agentId, address newWallet, uint256 deadline, bytes calldata signature) external",
  "function getAgentWallet(uint256 agentId) external view returns (address)",
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
]);

const REPUTATION_ABI = parseAbi([
  "function giveFeedback(uint256 agentId, int128 value, uint8 valueDecimals, string calldata tag1, string calldata tag2, string calldata endpoint, string calldata feedbackURI, bytes32 feedbackHash) external",
  "function getSummary(uint256 agentId, address[] calldata clientAddresses, string calldata tag1, string calldata tag2) external view returns (uint64 count, int128 summaryValue, uint8 summaryValueDecimals)",
]);

// Pre-computed hash helpers used in createAndBindWallet.
// keccak256 of a UTF-8 string encoded as hex bytes.
const strHash = (s: string): Hex => keccak256(toHex(s));

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT      = path.resolve(__dirname, "..");
const CONTRACTS_ROOT = path.join(REPO_ROOT, "contracts");

config({ path: path.join(REPO_ROOT, ".env") });

const STATE_FILE = path.join(REPO_ROOT, ".demo-state.json");
const STATE_TMP = path.join(REPO_ROOT, ".demo-state.json.tmp");
const PARTIAL_FILE = path.join(REPO_ROOT, ".demo-state.json.partial");

const BUYER_JSON_PATH = path.join(REPO_ROOT, "apps/buyer-agent/public/buyer.json");
const SELLER_A_JSON_PATH = path.join(REPO_ROOT, "apps/seller-agent/public/sellerA.json");
const SELLER_B_JSON_PATH = path.join(REPO_ROOT, "apps/seller-agent/public/sellerB.json");

const ZERO_BYTES32 = `0x${"00".repeat(32)}` as Hex;

// ── Env validation ─────────────────────────────────────────────────────────

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v || v.trim() === "") {
    console.error(`Missing required env var: ${name}`);
    process.exit(1);
  }
  return v.trim();
}

const RPC_URL = requireEnv("BASE_SEPOLIA_RPC_URL");
const _deployerRaw = requireEnv("DEPLOYER_PRIVATE_KEY");
const DEPLOYER_KEY = (_deployerRaw.startsWith("0x") ? _deployerRaw : `0x${_deployerRaw}`) as Hex;
const BASESCAN_API_KEY = requireEnv("BASESCAN_API_KEY");
const CDP_API_KEY_ID = requireEnv("CDP_API_KEY_ID");
const CDP_API_KEY_SECRET = requireEnv("CDP_API_KEY_SECRET");
const CDP_WALLET_SECRET = requireEnv("CDP_WALLET_SECRET");

// ── Helpers ────────────────────────────────────────────────────────────────

function redactKey(key: string): string {
  if (key.length < 6) return "****";
  return `0x...${key.slice(-4)}`;
}

const AUTO_YES = process.argv.includes("--yes") || process.env["CI"] === "true";

async function prompt(question: string): Promise<string> {
  if (AUTO_YES) {
    process.stdout.write(`${question} [y/N]: y\n`);
    return "y";
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim().toLowerCase());
    });
  });
}

async function confirm(message: string): Promise<void> {
  const answer = await prompt(`${message} [y/N]: `);
  if (answer !== "y") {
    console.log("Aborted.");
    process.exit(0);
  }
}

function patchAgentId(filePath: string, placeholder: string, agentId: string): void {
  const content = readFileSync(filePath, "utf8");
  writeFileSync(filePath, content.replace(`"${placeholder}"`, `"${agentId}"`), "utf8");
}

function shell(cmd: string): string {
  return execSync(cmd, { encoding: "utf8", env: process.env }).trim();
}

// ── Idempotency check ──────────────────────────────────────────────────────

function checkAlreadySeeded(): void {
  if (!existsSync(STATE_FILE)) return;

  const raw = JSON.parse(readFileSync(STATE_FILE, "utf8")) as Record<string, unknown>;
  const agents = raw["agents"] as Record<string, Record<string, string>> | undefined;
  const reviews = raw["trustedReviewers"] as unknown[] | undefined;

  const allPopulated =
    raw["escrow"] &&
    agents?.["buyer"]?.["agentId"] &&
    agents?.["sellerA"]?.["agentId"] &&
    agents?.["sellerB"]?.["agentId"] &&
    reviews &&
    reviews.length === 5;

  if (allPopulated) {
    console.log("Already seeded. Run `pnpm reset` first to re-seed with fresh agent identities.");
    process.exit(0);
  }

  const missing: string[] = [];
  if (!raw["escrow"]) missing.push("escrow");
  if (!agents?.["buyer"]?.["agentId"]) missing.push("agents.buyer.agentId");
  if (!agents?.["sellerA"]?.["agentId"]) missing.push("agents.sellerA.agentId");
  if (!agents?.["sellerB"]?.["agentId"]) missing.push("agents.sellerB.agentId");
  if (!reviews || reviews.length !== 5) missing.push("trustedReviewers (need 5)");
  console.error(`.demo-state.json exists but is incomplete. Missing: ${missing.join(", ")}`);
  console.error("Run `pnpm reset` to clear state and start fresh.");
  process.exit(1);
}

// ── Balance check ──────────────────────────────────────────────────────────

async function checkDeployerBalance(deployerAddress: Address, gasPrice: bigint): Promise<void> {
  const publicClient = createPublicClient({ chain: baseSepolia, transport: http(RPC_URL) });
  const balance = await publicClient.getBalance({ address: deployerAddress });

  // Fixed ETH: 3 owner EOAs + 5 reviewer EOAs × 0.005 ETH = 0.04 ETH
  const transferEth = parseEther("0.04");
  // Estimated gas components at current gas price
  const gasUnits =
    1_500_000n + // deploy
    600_000n + // 3× register
    300_000n + // 3× setAgentWallet
    1_500_000n + // 10× giveFeedback
    168_000n; // 8× ETH transfer overhead (21k each)
  // 2× safety margin on gas component only
  const required = transferEth + gasUnits * gasPrice * 2n;

  if (balance < required) {
    const fmt = (v: bigint) => (Number(v) / 1e18).toFixed(6);
    console.error(
      `Insufficient deployer balance. Need ≥ ${fmt(required)} ETH, have ${fmt(balance)} ETH.`,
    );
    process.exit(1);
  }
  console.log(`Deployer balance: ${(Number(balance) / 1e18).toFixed(6)} ETH — sufficient.`);
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log("\n=== Phase 4 seed script ===\n");

  checkAlreadySeeded();

  // ── Clients ───────────────────────────────────────────────────────────
  const publicClient = createPublicClient({ chain: baseSepolia, transport: http(RPC_URL) });
  const deployerAcct = privateKeyToAccount(DEPLOYER_KEY);
  const deployerWallet = createWalletClient({
    account: deployerAcct,
    chain: baseSepolia,
    transport: http(RPC_URL),
  });

  const cdp = new CdpClient({
    apiKeyId: CDP_API_KEY_ID,
    apiKeySecret: CDP_API_KEY_SECRET,
    walletSecret: CDP_WALLET_SECRET,
  });

  // ── Balance check ─────────────────────────────────────────────────────
  const gasPrice = await publicClient.getGasPrice();
  console.log(`Gas price: ${(Number(gasPrice) / 1e9).toFixed(6)} gwei`);
  await checkDeployerBalance(deployerAcct.address, gasPrice);

  // ── STEP 1: Agent JSON files already templated; dirs ensured ──────────
  console.log("\n[1/6] Agent registration JSON templates in place.");
  mkdirSync(path.dirname(BUYER_JSON_PATH), { recursive: true });
  mkdirSync(path.dirname(SELLER_A_JSON_PATH), { recursive: true });

  // ── Deploy ────────────────────────────────────────────────────────────
  console.log("\n[deploy] Simulating deployment...");
  const simOutput = shell(
    `cd "${CONTRACTS_ROOT}" && forge script script/Deploy.s.sol --rpc-url "${RPC_URL}" 2>&1`,
  );
  const simMatch = simOutput.match(/escrow\s+(0x[0-9a-fA-F]{40})/);
  const simEscrow = simMatch ? simMatch[1] : "(address known after broadcast)";
  const gasPriceGwei = (Number(gasPrice) / 1e9).toFixed(6);
  const estCostEth = (Number(1_500_000n * gasPrice) / 1e18).toFixed(6);

  console.log(`
=== Deployment simulation ===
Chain:          Base Sepolia (84532)
Contract:       ReputationGatedEscrow
Constructor:    IDENTITY_REGISTRY=${IDENTITY_REGISTRY}
                REPUTATION_REGISTRY=${REPUTATION_REGISTRY}
                USDC=0x036CbD53842c5426634e7929541eC2318f3dCF7e
Estimated gas:  ~1,500,000
Gas price:      ${gasPriceGwei} gwei
Estimated cost: ~${estCostEth} ETH
Deployer:       ${deployerAcct.address}
Simulated addr: ${simEscrow}
`);
  await confirm("Broadcast deployment?");

  console.log("Broadcasting deployment...");
  const deployOutput = shell(
    `cd "${CONTRACTS_ROOT}" && forge script script/Deploy.s.sol \
      --rpc-url "${RPC_URL}" \
      --broadcast \
      --private-key "${DEPLOYER_KEY}" 2>&1`,
  );
  const deployMatch = deployOutput.match(/escrow\s+(0x[0-9a-fA-F]{40})/);
  if (!deployMatch) {
    console.error("Could not parse deployed escrow address from forge output:");
    console.error(deployOutput);
    process.exit(1);
  }
  const escrowAddress = deployMatch[1] as Address;
  const deployedAt = new Date().toISOString();
  console.log(`Escrow deployed: ${escrowAddress}`);

  // Partial sentinel so re-runs detect incomplete state
  writeFileSync(PARTIAL_FILE, JSON.stringify({ escrow: escrowAddress, deployedAt }, null, 2));

  // ── STEP 2: Mint agent NFTs ───────────────────────────────────────────
  console.log("\n[2/6] Generating owner EOAs...");
  const buyerOwnerKey = generatePrivateKey();
  const sellerAOwnerKey = generatePrivateKey();
  const sellerBOwnerKey = generatePrivateKey();
  const buyerOwner = privateKeyToAccount(buyerOwnerKey);
  const sellerAOwner = privateKeyToAccount(sellerAOwnerKey);
  const sellerBOwner = privateKeyToAccount(sellerBOwnerKey);

  console.log(`  buyer   owner EOA: ${buyerOwner.address}`);
  console.log(`  sellerA owner EOA: ${sellerAOwner.address}`);
  console.log(`  sellerB owner EOA: ${sellerBOwner.address}`);

  await confirm("\nFund owner EOAs (0.005 ETH each) and mint agent NFTs?");

  // Fund owner EOAs sequentially — parallel sends from the same account reuse the same nonce
  // on some RPCs, causing "replacement transaction underpriced" errors.
  console.log("  Funding owner EOAs...");
  for (const { address, label } of [
    { address: buyerOwner.address,   label: "buyer"   },
    { address: sellerAOwner.address, label: "sellerA" },
    { address: sellerBOwner.address, label: "sellerB" },
  ]) {
    const h = await deployerWallet.sendTransaction({ to: address, value: parseEther("0.005") });
    await publicClient.waitForTransactionReceipt({ hash: h });
    console.log(`  funded ${label} owner (${address})`);
  }
  console.log("  Owner EOAs funded.");

  // Register agents — sequential for deterministic agentId ordering
  async function registerAgent(ownerKey: Hex, agentURI: string, label: string): Promise<bigint> {
    const acct = privateKeyToAccount(ownerKey);
    const wallet = createWalletClient({
      account: acct,
      chain: baseSepolia,
      transport: http(RPC_URL),
    });
    const hash = await wallet.writeContract({
      address: IDENTITY_REGISTRY,
      abi: IDENTITY_ABI,
      functionName: "register",
      args: [agentURI],
      account: acct,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    // ERC-721 Transfer(from=0x0, to=owner, tokenId=agentId)
    const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
    const ZERO_TOPIC = "0x0000000000000000000000000000000000000000000000000000000000000000";
    const mintLog = receipt.logs.find(
      (l) => l.topics[0] === TRANSFER_TOPIC && l.topics[1] === ZERO_TOPIC,
    );
    if (!mintLog?.topics[3]) throw new Error(`Could not parse agentId from ${label} register tx`);
    const agentId = BigInt(mintLog.topics[3]);
    console.log(`  ${label} agentId: ${agentId}`);
    return agentId;
  }

  const buyerAgentURI = "http://localhost:3001/buyer.json";
  const sellerAAgentURI = "http://localhost:4001/sellerA.json";
  const sellerBAgentURI = "http://localhost:4002/sellerB.json";

  const buyerAgentId = await registerAgent(buyerOwnerKey, buyerAgentURI, "buyer");
  const sellerAAgentId = await registerAgent(sellerAOwnerKey, sellerAAgentURI, "sellerA");
  const sellerBAgentId = await registerAgent(sellerBOwnerKey, sellerBAgentURI, "sellerB");

  // Patch real agentIds into the registration JSON files
  patchAgentId(BUYER_JSON_PATH, "__BUYER_AGENT_ID__", buyerAgentId.toString());
  patchAgentId(SELLER_A_JSON_PATH, "__SELLER_A_AGENT_ID__", sellerAAgentId.toString());
  patchAgentId(SELLER_B_JSON_PATH, "__SELLER_B_AGENT_ID__", sellerBAgentId.toString());
  console.log("  Registration JSON files updated with real agentIds.");

  // ── STEP 3: Create CDP smart wallets and bind via EIP-712 ─────────────
  console.log("\n[3/6] Creating CDP smart wallets and binding via setAgentWallet...");

  async function createAndBindWallet(
    ownerKey: Hex,
    agentId: bigint,
    label: string,
  ): Promise<Address> {
    const ownerAcct = privateKeyToAccount(ownerKey);
    const ownerWallet = createWalletClient({
      account: ownerAcct,
      chain: baseSepolia,
      transport: http(RPC_URL),
    });

    // Derive the CDP smart wallet address for this owner.
    const serverAccount = await cdp.evm.importAccount({ privateKey: ownerKey });
    const smartAccount = await cdp.evm.createSmartAccount({ owner: serverAccount });
    const smartWalletAddress = smartAccount.address as Address;
    console.log(`  ${label} CDP smart wallet: ${smartWalletAddress}`);

    // Pre-deploy the smart wallet via the Coinbase factory if not yet deployed.
    // IdentityRegistry's ERC-1271 path calls isValidSignature via staticcall, so
    // the contract must exist on-chain before setAgentWallet is called.
    const existingCode = await publicClient.getCode({ address: smartWalletAddress });
    if (!existingCode || existingCode === "0x") {
      console.log(`  ${label} deploying smart wallet...`);
      const ownerBytes = encodeAbiParameters(
        [{ type: "address" }],
        [ownerAcct.address],
      );
      const deployHash = await deployerWallet.writeContract({
        address: COINBASE_SW_FACTORY,
        abi: COINBASE_SW_FACTORY_ABI,
        functionName: "createAccount",
        args: [[ownerBytes], 0n],
      });
      await publicClient.waitForTransactionReceipt({ hash: deployHash });
      console.log(`  ${label} smart wallet deployed.`);
    }

    // The deployed Coinbase Smart Wallet implementation re-hashes the incoming digest
    // via its own EIP-712 domain before ECDSA recovery:
    //   replaySafeHash = wallet._hashTypedDataV4(
    //     keccak256(abi.encode(COINBASE_SW_MSG_TYPEHASH, identityRegistryDigest))
    //   )
    // where COINBASE_SW_MSG_TYPEHASH = keccak256("CoinbaseSmartWalletMessage(bytes32 hash)")
    // We must sign replaySafeHash, not the raw IdentityRegistry digest.
    const block = await publicClient.getBlock();
    const deadline = block.timestamp + 300n;

    // Step 1: compute IdentityRegistry's EIP-712 digest for the AgentWalletSet struct.
    const EIP712_DOMAIN_TYPEHASH = strHash("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    const IDENTITY_DOMAIN_SEP = keccak256(encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }, { type: "address" }],
      [EIP712_DOMAIN_TYPEHASH, strHash("ERC8004IdentityRegistry"), strHash("1"), 84532n, IDENTITY_REGISTRY],
    ));
    const AGENT_WALLET_SET_TYPEHASH = strHash("AgentWalletSet(uint256 agentId,address newWallet,address owner,uint256 deadline)");
    const structHash = keccak256(encodeAbiParameters(
      [{ type: "bytes32" }, { type: "uint256" }, { type: "address" }, { type: "address" }, { type: "uint256" }],
      [AGENT_WALLET_SET_TYPEHASH, agentId, smartWalletAddress, ownerAcct.address, deadline],
    ));
    const identityDigest = keccak256(concat(["0x1901", IDENTITY_DOMAIN_SEP, structHash]));

    // Step 2: compute the smart wallet's replay-safe hash wrapping the identity digest.
    // The deployed Coinbase Smart Wallet re-hashes via its own domain before ECDSA recovery.
    const CSW_MSG_TYPEHASH = strHash("CoinbaseSmartWalletMessage(bytes32 hash)");
    const CSW_DOMAIN_SEP = keccak256(encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }, { type: "address" }],
      [EIP712_DOMAIN_TYPEHASH, strHash("Coinbase Smart Wallet"), strHash("1"), 84532n, smartWalletAddress],
    ));
    const cswStructHash = keccak256(encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }],
      [CSW_MSG_TYPEHASH, identityDigest],
    ));
    const replaySafeHash = keccak256(concat(["0x1901", CSW_DOMAIN_SEP, cswStructHash]));

    // Step 3: sign the replay-safe hash with no prefix.
    // signMessage adds \x19Ethereum Signed Message prefix; the smart wallet's
    // SignatureCheckerLib.isValidSignatureNow does plain ecrecover, so we must
    // use account.sign() which produces a raw ECDSA sig over the hash directly.
    const { r, s, v } = await sign({ hash: replaySafeHash, privateKey: ownerKey });
    const rawSig: Hex = `0x${r.slice(2)}${s.slice(2)}${v === 27n ? "1b" : "1c"}`;

    // Encode as single SignatureWrapper struct (not an array).
    const wrappedSig = encodeAbiParameters(
      [{ type: "tuple", components: [{ name: "ownerIndex", type: "uint256" }, { name: "signatureData", type: "bytes" }] }],
      [{ ownerIndex: 0n, signatureData: rawSig }],
    ) as Hex;

    const hash = await ownerWallet.writeContract({
      address: IDENTITY_REGISTRY,
      abi: IDENTITY_ABI,
      functionName: "setAgentWallet",
      args: [agentId, smartWalletAddress, deadline, wrappedSig],
      account: ownerAcct,
    });
    await publicClient.waitForTransactionReceipt({ hash });
    console.log(`  ${label} agentWallet bound.`);
    return smartWalletAddress;
  }

  const buyerWallet = await createAndBindWallet(buyerOwnerKey, buyerAgentId, "buyer");
  const sellerAWallet = await createAndBindWallet(sellerAOwnerKey, sellerAAgentId, "sellerA");
  const sellerBWallet = await createAndBindWallet(sellerBOwnerKey, sellerBAgentId, "sellerB");

  // ── STEP 4: Generate + fund 5 reviewer EOAs ───────────────────────────
  console.log("\n[4/6] Generating reviewer EOAs...");
  const reviewers = Array.from({ length: 5 }, (_, i) => {
    const privKey = generatePrivateKey();
    const address = privateKeyToAccount(privKey).address;
    console.log(`  reviewer[${i}]: ${address}`);
    return { privKey, address };
  });

  console.log("  Funding reviewers (0.005 ETH each)...");
  for (const r of reviewers) {
    const h = await deployerWallet.sendTransaction({ to: r.address, value: parseEther("0.005") });
    await publicClient.waitForTransactionReceipt({ hash: h });
  }
  console.log("  All reviewers funded.");

  // ── STEP 5: Post seed feedback ────────────────────────────────────────
  console.log("\n[5/6] Posting seed feedback (10 transactions, sequential)...");
  const sellerAValues = [95, 92, 100, 88, 96] as const;
  const sellerBValues = [40, 35, 60, 45, 30] as const;

  for (let i = 0; i < 5; i++) {
    const reviewerAcct = privateKeyToAccount(reviewers[i].privKey);
    const reviewerWallet = createWalletClient({
      account: reviewerAcct,
      chain: baseSepolia,
      transport: http(RPC_URL),
    });

    const hashA = await reviewerWallet.writeContract({
      address: REPUTATION_REGISTRY,
      abi: REPUTATION_ABI,
      functionName: "giveFeedback",
      args: [sellerAAgentId, BigInt(sellerAValues[i]), 0, "successRate", "", "", "", ZERO_BYTES32],
      account: reviewerAcct,
    });
    await publicClient.waitForTransactionReceipt({ hash: hashA });
    console.log(`  reviewer[${i}] → sellerA: ${sellerAValues[i]}`);

    const hashB = await reviewerWallet.writeContract({
      address: REPUTATION_REGISTRY,
      abi: REPUTATION_ABI,
      functionName: "giveFeedback",
      args: [sellerBAgentId, BigInt(sellerBValues[i]), 0, "successRate", "", "", "", ZERO_BYTES32],
      account: reviewerAcct,
    });
    await publicClient.waitForTransactionReceipt({ hash: hashB });
    console.log(`  reviewer[${i}] → sellerB: ${sellerBValues[i]}`);
  }

  // ── STEP 6: Verify on-chain state ────────────────────────────────────
  console.log("\n[6/6] Verifying on-chain state...");

  for (const { agentId, expected, label } of [
    { agentId: buyerAgentId, expected: buyerWallet, label: "buyer" },
    { agentId: sellerAAgentId, expected: sellerAWallet, label: "sellerA" },
    { agentId: sellerBAgentId, expected: sellerBWallet, label: "sellerB" },
  ]) {
    const actual = await publicClient.readContract({
      address: IDENTITY_REGISTRY,
      abi: IDENTITY_ABI,
      functionName: "getAgentWallet",
      args: [agentId],
    });
    if (actual.toLowerCase() !== expected.toLowerCase()) {
      console.error(
        `VERIFY FAILED: ${label} agentWallet mismatch. Expected ${expected}, got ${actual}`,
      );
      process.exit(1);
    }
    console.log(`  ${label} agentWallet OK: ${actual}`);
  }

  const reviewerAddresses = reviewers.map((r) => r.address);

  async function waitForCount(agentId: bigint, _label: string, minCount: bigint, retries = 6): Promise<[bigint, bigint]> {
    for (let attempt = 0; attempt < retries; attempt++) {
      const [count, sum] = await publicClient.readContract({
        address: REPUTATION_REGISTRY,
        abi: REPUTATION_ABI,
        functionName: "getSummary",
        args: [agentId, reviewerAddresses, "successRate", ""],
      });
      if (count >= minCount) return [count, sum];
      if (attempt < retries - 1) await new Promise((r) => setTimeout(r, 3000));
    }
    const [count, sum] = await publicClient.readContract({
      address: REPUTATION_REGISTRY,
      abi: REPUTATION_ABI,
      functionName: "getSummary",
      args: [agentId, reviewerAddresses, "successRate", ""],
    });
    return [count, sum];
  }

  const [countA, sumA] = await waitForCount(sellerAAgentId, "sellerA", 5n);
  if (countA < 5n || sumA < 88n || sumA > 100n) {
    console.error(
      `VERIFY FAILED: sellerA count=${countA} summaryValue=${sumA} (expected count>=5, value in 88–100)`,
    );
    process.exit(1);
  }
  console.log(`  sellerA reputation OK: count=${countA}, summaryValue=${sumA}`);

  const [countB, sumB] = await waitForCount(sellerBAgentId, "sellerB", 5n);
  if (countB < 5n || sumB < 30n || sumB > 60n) {
    console.error(
      `VERIFY FAILED: sellerB count=${countB} summaryValue=${sumB} (expected count>=5, value in 30–60)`,
    );
    process.exit(1);
  }
  console.log(`  sellerB reputation OK: count=${countB}, summaryValue=${sumB}`);

  // ── Confirmation stop before writing state file ───────────────────────
  console.log(`
=== Seed complete — about to write .demo-state.json ===
escrow:        ${escrowAddress}
deployedAt:    ${deployedAt}
buyer:         agentId=${buyerAgentId}  wallet=${buyerWallet}  ownerPrivKey=${redactKey(buyerOwnerKey)}
sellerA:       agentId=${sellerAAgentId}  wallet=${sellerAWallet}  ownerPrivKey=${redactKey(sellerAOwnerKey)}
sellerB:       agentId=${sellerBAgentId}  wallet=${sellerBWallet}  ownerPrivKey=${redactKey(sellerBOwnerKey)}
${reviewers.map((r, i) => `reviewer[${i}]:  address=${r.address}  privKey=${redactKey(r.privKey)}`).join("\n")}
`);
  await confirm("Write .demo-state.json?");

  // ── Atomic write ──────────────────────────────────────────────────────
  const state = {
    deployedAt,
    escrow: escrowAddress,
    agents: {
      buyer: { agentId: buyerAgentId.toString(), wallet: buyerWallet, privateKey: buyerOwnerKey },
      sellerA: {
        agentId: sellerAAgentId.toString(),
        wallet: sellerAWallet,
        privateKey: sellerAOwnerKey,
      },
      sellerB: {
        agentId: sellerBAgentId.toString(),
        wallet: sellerBWallet,
        privateKey: sellerBOwnerKey,
      },
    },
    trustedReviewers: reviewers.map((r) => ({ address: r.address, privateKey: r.privKey })),
  };

  writeFileSync(STATE_TMP, JSON.stringify(state, null, 2), "utf8");
  renameSync(STATE_TMP, STATE_FILE);
  if (existsSync(PARTIAL_FILE)) unlinkSync(PARTIAL_FILE);

  console.log(".demo-state.json written.");

  // ── Basescan verification ─────────────────────────────────────────────
  console.log("\nVerifying contract on Basescan...");
  const constructorArgs = shell(
    `cast abi-encode "constructor(address,address,address)" \
      ${IDENTITY_REGISTRY} ${REPUTATION_REGISTRY} 0x036CbD53842c5426634e7929541eC2318f3dCF7e`,
  );
  try {
    shell(
      `cd "${CONTRACTS_ROOT}" && forge verify-contract \
        ${escrowAddress} \
        src/ReputationGatedEscrow.sol:ReputationGatedEscrow \
        --chain-id 84532 \
        --compiler-version 0.8.24 \
        --optimizer-runs 200 \
        --via-ir \
        --constructor-args ${constructorArgs} \
        --etherscan-api-key "${BASESCAN_API_KEY}" \
        --watch`,
    );
    console.log(`Contract verified: https://sepolia.basescan.org/address/${escrowAddress}#code`);
  } catch {
    console.warn("Basescan verification failed (non-fatal). Retry manually with:");
    console.warn(
      `  forge verify-contract ${escrowAddress} \\
    contracts/src/ReputationGatedEscrow.sol:ReputationGatedEscrow \\
    --chain-id 84532 --compiler-version 0.8.24 --optimizer-runs 200 --via-ir \\
    --constructor-args ${constructorArgs} \\
    --etherscan-api-key $BASESCAN_API_KEY --watch`,
    );
  }

  console.log(`
=== Phase 4 complete ===
Escrow:  ${escrowAddress}
sellerA: agentId=${sellerAAgentId}, successRate≈${sumA}
sellerB: agentId=${sellerBAgentId}, successRate≈${sumB}
`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});

// demo-state.json schema: { buyer, sellerA, sellerB, reviewers[], escrowAddress, registries }
