import { createPublicClient, http } from "viem";
import { baseSepolia } from "viem/chains";

const RPC_URL =
  process.env["CDP_RPC_URL"] ??
  process.env["BASE_SEPOLIA_RPC_URL"] ??
  "https://sepolia.base.org";

// WSS unavailable on CDP RPC — use HTTP with aggressive polling interval.
// At 1s poll + ~2s Base block time, worst-case SSE latency is ~3s (acceptable for demo).
export const publicClient = createPublicClient({
  chain: baseSepolia,
  transport: http(RPC_URL, { timeout: 10_000 }),
  pollingInterval: 1_000,
});
