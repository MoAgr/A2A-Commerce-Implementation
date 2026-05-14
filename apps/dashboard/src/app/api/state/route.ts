import { NextResponse } from "next/server";
import { getSafeDemoState } from "@/lib/demoState";
import { publicClient } from "@/lib/publicClient";
import { escrowAbi, reputationRegistryAbi } from "@/lib/abis";
import { REPUTATION_REGISTRY } from "@repo/shared";
import { getGatingDecisions } from "@/lib/eventStore";

export const dynamic = "force-dynamic";

export async function GET() {
  const state = getSafeDemoState();

  // All RPC calls are best-effort — dashboard renders even when chain is unreachable
  const blockNumber = await publicClient.getBlockNumber().then((n) => n.toString()).catch(() => "0");

  const nextTradeId = await publicClient
    .readContract({ address: state.escrow, abi: escrowAbi, functionName: "nextTradeId", args: [] })
    .then((r) => (r as bigint).toString())
    .catch(() => "0");

  const fetchRep = (agentId: string) =>
    publicClient
      .readContract({
        address: REPUTATION_REGISTRY,
        abi: reputationRegistryAbi,
        functionName: "getSummary",
        args: [BigInt(agentId), state.trustedReviewers, "successRate", ""],
      })
      .then((r) => {
        const [count, value, decimals] = r as [bigint, bigint, number];
        return { count: count.toString(), value: value.toString(), decimals };
      })
      .catch(() => ({ count: "0", value: "0", decimals: 0 }));

  const [repA, repB] = await Promise.all([
    fetchRep(state.agents.sellerA.agentId),
    fetchRep(state.agents.sellerB.agentId),
  ]);

  return NextResponse.json({
    escrow: state.escrow,
    agents: state.agents,
    trustedReviewers: state.trustedReviewers,
    blockNumber,
    nextTradeId,
    reputation: { sellerA: repA, sellerB: repB },
    gatingDecisions: getGatingDecisions(),
    recentEvents: [],
  });
}
