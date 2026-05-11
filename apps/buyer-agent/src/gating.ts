import type { Address } from "viem";
import { createPublicClient, http } from "viem";
import { baseSepolia } from "viem/chains";
import { REPUTATION_REGISTRY, reputationRegistryAbi } from "@repo/shared";

export interface GatingResult {
  proceed: boolean;
  noFeedbackOptIn: boolean;
  observedRateBps: number;
  observedCount: number;
  thresholdBps: number;
  reason?: "no_feedback_opt_in" | "insufficient_samples" | "below_threshold" | "passed";
}

const REQUIRED_BPS = 7500; // 75% successRate floor
const MIN_SAMPLES = 3;

/**
 * Reputation gating algorithm per SPEC §5.2.
 * Fetches successRate summary from ReputationRegistry and applies the threshold check.
 */
export async function gatingCheck(
  sellerAgentId: string,
  sellerLabel: string,
  trustedReviewers: Address[],
  rpcUrl: string
): Promise<GatingResult> {
  const publicClient = createPublicClient({
    chain: baseSepolia,
    transport: http(rpcUrl),
  });

  const [count, summaryValue, summaryValueDecimals] = (await publicClient.readContract({
    address: REPUTATION_REGISTRY,
    abi: reputationRegistryAbi,
    functionName: "getSummary",
    args: [BigInt(sellerAgentId), trustedReviewers, "successRate", ""],
  })) as [bigint, bigint, number];

  if (count === 0n) {
    // No feedback — buyer may opt in with noFeedbackOptIn flag
    console.log(
      `[gate] NO_FEEDBACK_OPT_IN ${sellerLabel} (agentId=${sellerAgentId}): count=0 — proceeding with noFeedbackOptIn=true`
    );
    return {
      proceed: true,
      noFeedbackOptIn: true,
      observedRateBps: 0,
      observedCount: 0,
      thresholdBps: REQUIRED_BPS,
      reason: "no_feedback_opt_in",
    };
  }

  // Normalize to basis points (successRate values are %, decimals=0 → multiply by 100 for bps)
  const observedRateBps = Number(
    (summaryValue * 100n) / 10n ** BigInt(summaryValueDecimals)
  );
  const observedCount = Number(count);

  if (count < BigInt(MIN_SAMPLES)) {
    console.log(
      `[gate] REJECTED ${sellerLabel} (agentId=${sellerAgentId}): observed=${(observedRateBps / 100).toFixed(0)}% count=${observedCount} threshold=${REQUIRED_BPS / 100}% reason=insufficient_samples`
    );
    return {
      proceed: false,
      noFeedbackOptIn: false,
      observedRateBps,
      observedCount,
      thresholdBps: REQUIRED_BPS,
      reason: "insufficient_samples",
    };
  }

  if (observedRateBps < REQUIRED_BPS) {
    console.log(
      `[gate] REJECTED ${sellerLabel} (agentId=${sellerAgentId}): observed=${(observedRateBps / 100).toFixed(0)}% count=${observedCount} threshold=${REQUIRED_BPS / 100}% reason=below_threshold`
    );
    return {
      proceed: false,
      noFeedbackOptIn: false,
      observedRateBps,
      observedCount,
      thresholdBps: REQUIRED_BPS,
      reason: "below_threshold",
    };
  }

  console.log(
    `[gate] ACCEPTED ${sellerLabel} (agentId=${sellerAgentId}): observed=${(observedRateBps / 100).toFixed(0)}% count=${observedCount} threshold=${REQUIRED_BPS / 100}%`
  );
  return {
    proceed: true,
    noFeedbackOptIn: false,
    observedRateBps,
    observedCount,
    thresholdBps: REQUIRED_BPS,
    reason: "passed",
  };
}

// fix: gate check called before createTrade -- was incorrectly called after in v1 wiring
