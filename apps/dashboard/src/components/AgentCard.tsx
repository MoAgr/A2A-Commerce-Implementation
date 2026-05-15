import StateBadge from "./StateBadge";
import TradeProgress from "./TradeProgress";
import type { AgentActivity, GatingDecision, StreamedEvent } from "@/lib/events-client";

const BASESCAN = "https://sepolia.basescan.org";

interface Props {
  role: "buyer" | "sellerA" | "sellerB";
  agentId: string;
  wallet: string;
  activity: AgentActivity;
  gatingDecisions?: GatingDecision[];
  repSummary?: { count: string; value: string };
  usdcBalance?: string;   // atomic units string, e.g. "300000"
  usdcDelta?: string;     // signed atomic units, e.g. "-100000" or "+100000"
}

const ROLE_LABEL: Record<string, string> = {
  buyer:   "Buyer Agent",
  sellerA: "Seller A",
  sellerB: "Seller B",
};

function shortAddr(addr: string) {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function fmtUsdc(atomic: string): string {
  const n = Number(atomic) / 1e6;
  return n.toFixed(2);
}

function eventLabel(ev: StreamedEvent): string {
  const a = ev.args;
  switch (ev.type) {
    case "TradeCreated":    return `TradeCreated #${a["tradeId"]}`;
    case "TradeFunded":     return `TradeFunded #${a["tradeId"]}`;
    case "TaskAcknowledged":return `Acknowledged #${a["tradeId"]}`;
    case "TaskDelivered":   return `Delivered #${a["tradeId"]}`;
    case "TradeSettled":    return `Settled #${a["tradeId"]} score=${a["finalScore"]}`;
    case "TradeReclaimed":  return `Reclaimed #${a["tradeId"]}`;
    case "TradeCancelled":  return `Cancelled #${a["tradeId"]}`;
    case "NewFeedback":     return `Feedback tag=${a["tag1"]} val=${a["value"]}`;
    case "GatingDecision":  return `Gating ${a["passed"] ? "PASS" : "FAIL"} agentId=${a["sellerAgentId"]}`;
    default:                return ev.type;
  }
}

export default function AgentCard({
  role,
  agentId,
  wallet,
  activity,
  gatingDecisions,
  repSummary,
  usdcBalance,
  usdcDelta,
}: Props) {
  const label = ROLE_LABEL[role] ?? role;
  const hasBalance = usdcBalance !== undefined && usdcBalance !== "0";
  const deltaNum = usdcDelta ? Number(usdcDelta) : 0;
  const deltaPositive = deltaNum > 0;

  // Find the gating decision for this seller (used on sellerB card)
  const myGatingDecision =
    (role === "sellerA" || role === "sellerB")
      ? gatingDecisions?.find((d) => d.sellerAgentId === agentId)
      : undefined;

  return (
    <div className="bg-neutral-900 border border-neutral-800 rounded-lg p-4 flex flex-col gap-3">
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs text-neutral-500 font-mono mb-0.5">{label}</div>
          <div className="text-sm font-semibold text-neutral-100">
            agentId <span className="font-mono text-blue-400">{agentId}</span>
          </div>
        </div>
        <StateBadge state={activity.tradeState} />
      </div>

      {/* Wallet */}
      <div className="text-xs text-neutral-500">
        wallet:{" "}
        <a
          href={`${BASESCAN}/address/${wallet}`}
          target="_blank"
          rel="noreferrer"
          className="font-mono text-neutral-300 hover:text-blue-400 transition-colors"
        >
          {shortAddr(wallet)}
        </a>
      </div>

      {/* USDC balance */}
      {hasBalance && (
        <div className="text-xs text-neutral-500">
          balance:{" "}
          <span className="font-mono text-neutral-200">{fmtUsdc(usdcBalance!)} USDC</span>
          {usdcDelta && deltaNum !== 0 && (
            <span className={`ml-1.5 font-mono text-xs ${deltaPositive ? "text-green-400" : "text-red-400"}`}>
              ({deltaPositive ? "+" : ""}{fmtUsdc(usdcDelta)})
            </span>
          )}
        </div>
      )}

      {/* Reputation (sellers only) */}
      {repSummary && (
        <div className="text-xs text-neutral-500">
          successRate:{" "}
          <span className={`font-mono ${
            Number(repSummary.count) > 0
              ? Number(repSummary.value) >= 75 ? "text-green-400" : "text-red-400"
              : "text-neutral-500"
          }`}>
            {Number(repSummary.count) > 0
              ? `${repSummary.value}% (n=${repSummary.count})`
              : "no data"}
          </span>
        </div>
      )}

      {/* SellerB: gated-out callout */}
      {role === "sellerB" && myGatingDecision && !myGatingDecision.passed && (
        <div className="border border-red-900/60 bg-red-950/30 rounded px-2.5 py-2 text-xs">
          <div className="text-red-400 font-medium mb-0.5">Not selected — gated out</div>
          <div className="text-neutral-400">
            {myGatingDecision.observedRateBps / 100}% successRate below {myGatingDecision.thresholdBps / 100}% threshold
            {" "}(n={myGatingDecision.observedCount})
          </div>
          {activity.currentTradeId && (
            <div className="text-neutral-500 mt-0.5">
              Trade #{activity.currentTradeId} awarded to Seller A
            </div>
          )}
        </div>
      )}

      {/* Gating decisions (buyer card) */}
      {role === "buyer" && gatingDecisions && gatingDecisions.length > 0 && (
        <div className="border-t border-neutral-800 pt-2 flex flex-col gap-1">
          <div className="text-xs text-neutral-500 mb-1">Gating decisions</div>
          {gatingDecisions.map((d) => (
            <div key={d.sellerAgentId} className="flex items-center gap-2 text-xs">
              <span className={`font-mono px-1 rounded ${d.passed ? "bg-green-950 text-green-400" : "bg-red-950 text-red-400"}`}>
                {d.passed ? "PASS" : "FAIL"}
              </span>
              <span className="text-neutral-400">
                id={d.sellerAgentId} · {d.observedRateBps / 100}% (n={d.observedCount}) · {d.reason}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Lifecycle progress strip (buyer + sellerA only, when trade is active) */}
      {(role === "buyer" || role === "sellerA") && activity.timeline && (
        <TradeProgress timeline={activity.timeline} />
      )}

      {/* Recent activity */}
      {activity.lastEvents.length > 0 && (
        <div className="border-t border-neutral-800 pt-2 flex flex-col gap-1">
          <div className="text-xs text-neutral-500 mb-1">Recent</div>
          {activity.lastEvents
            .filter((ev) => ev.type !== "GatingDecision" || role === "buyer")
            .slice(-3)
            .map((ev) => (
              <div key={ev.id} className="text-xs text-neutral-400 font-mono truncate">
                {eventLabel(ev)}
              </div>
            ))}
        </div>
      )}

      {activity.lastEvents.length === 0 && !activity.currentTradeId && role !== "sellerB" && (
        <div className="text-xs text-neutral-600 italic">No activity yet</div>
      )}
    </div>
  );
}

// fix: gating badge now reads sellerAgentId from correct field -- was showing buyer agentId
