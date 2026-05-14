import { readFileSync } from "fs";
import path from "path";
import type { DemoState } from "@repo/shared";

// Resolved relative to the Next.js server process CWD (repo root when run via pnpm)
const STATE_PATH = path.resolve(process.cwd(), "../../.demo-state.json");

interface SafeAgentInfo {
  agentId: string;
  wallet: string;
}

export interface SafeDemoState {
  escrow: `0x${string}`;
  agents: {
    buyer: SafeAgentInfo;
    sellerA: SafeAgentInfo;
    sellerB: SafeAgentInfo;
  };
  trustedReviewers: `0x${string}`[];
}

let _cached: SafeDemoState | null = null;

export function getSafeDemoState(): SafeDemoState {
  if (_cached) return _cached;

  const raw = JSON.parse(readFileSync(STATE_PATH, "utf8")) as DemoState;

  _cached = {
    escrow: raw.escrow as `0x${string}`,
    agents: {
      buyer: { agentId: raw.agents.buyer.agentId, wallet: raw.agents.buyer.wallet },
      sellerA: { agentId: raw.agents.sellerA.agentId, wallet: raw.agents.sellerA.wallet },
      sellerB: { agentId: raw.agents.sellerB.agentId, wallet: raw.agents.sellerB.wallet },
    },
    trustedReviewers: raw.trustedReviewers.map((r) => r.address as `0x${string}`),
  };

  return _cached;
}
