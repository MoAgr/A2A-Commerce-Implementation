"use client";

import { useEffect, useRef } from "react";
import type { StreamedEvent } from "@/lib/events-client";

const BASESCAN = "https://sepolia.basescan.org";

interface Props {
  events: StreamedEvent[]; // newest first
}

const EVENT_COLORS: Record<string, string> = {
  TradeCreated:     "text-blue-400",
  TradeFunded:      "text-blue-300",
  TaskAcknowledged: "text-amber-400",
  TaskDelivered:    "text-orange-400",
  TradeSettled:     "text-green-400",
  TradeReclaimed:   "text-red-400",
  TradeCancelled:   "text-red-400",
  NewFeedback:      "text-purple-400",
  GatingDecision:   "text-neutral-300",
};

const EVENT_SOURCE: Record<string, string> = {
  TradeCreated:     "Escrow",
  TradeFunded:      "Escrow",
  TaskAcknowledged: "Escrow",
  TaskDelivered:    "Escrow",
  TradeSettled:     "Escrow",
  TradeReclaimed:   "Escrow",
  TradeCancelled:   "Escrow",
  NewFeedback:      "ReputationReg",
  GatingDecision:   "BuyerAgent",
};

function formatArgs(ev: StreamedEvent): string {
  const a = ev.args;
  switch (ev.type) {
    case "TradeCreated":
      return `tradeId=${a["tradeId"]} seller=${a["sellerAgentId"]} buyer=${a["buyerAgentId"]} amount=${Number(a["amount"]) / 1e6} USDC`;
    case "TradeFunded":
      return `tradeId=${a["tradeId"]}`;
    case "TaskAcknowledged":
      return `tradeId=${a["tradeId"]}`;
    case "TaskDelivered":
      return `tradeId=${a["tradeId"]}`;
    case "TradeSettled":
      return `tradeId=${a["tradeId"]} score=${a["finalScore"]} responseTime=${a["responseTimeMs"]}ms`;
    case "TradeReclaimed":
    case "TradeCancelled":
      return `tradeId=${a["tradeId"]}`;
    case "NewFeedback":
      return `agentId=${a["agentId"]} tag=${a["tag1"]} value=${a["value"]} index=${a["feedbackIndex"]}`;
    case "GatingDecision":
      return `seller=${a["sellerAgentId"]} ${a["passed"] ? "PASS" : "FAIL"} ${a["observedRateBps"] / 100}% (n=${a["observedCount"]}) vs ${a["thresholdBps"] / 100}% threshold`;
    default:
      return JSON.stringify(a).slice(0, 80);
  }
}

function relativeTime(ts: number): string {
  const diff = Math.floor((Date.now() - ts) / 1000);
  if (diff < 5)  return "just now";
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  return `${Math.floor(diff / 3600)}h ago`;
}

export default function EventFeed({ events }: Props) {
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    topRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [events.length]);

  return (
    <div className="bg-neutral-900 border border-neutral-800 rounded-lg overflow-hidden">
      <div className="px-4 py-2 border-b border-neutral-800 flex items-center justify-between">
        <span className="text-xs font-semibold text-neutral-400 uppercase tracking-widest">Event Feed</span>
        <span className="text-xs text-neutral-600">{events.length} events</span>
      </div>
      <div className="overflow-y-auto max-h-[500px] flex flex-col-reverse">
        <div ref={topRef} />
        {events.length === 0 && (
          <div className="px-4 py-6 text-xs text-neutral-600 italic text-center">
            Waiting for on-chain events…
          </div>
        )}
        {events.map((ev) => (
          <div
            key={ev.id}
            className="px-4 py-2 border-b border-neutral-800/50 flex items-start gap-3 hover:bg-neutral-800/30 transition-colors"
          >
            {/* Timestamp */}
            <span className="text-xs text-neutral-600 whitespace-nowrap pt-0.5 w-16 shrink-0">
              {relativeTime(ev.ts)}
            </span>

            {/* Source */}
            <span className="text-xs text-neutral-500 whitespace-nowrap pt-0.5 w-28 shrink-0 font-mono">
              {EVENT_SOURCE[ev.type] ?? ev.type}
            </span>

            {/* Event name */}
            <span className={`text-xs font-mono font-medium whitespace-nowrap pt-0.5 w-36 shrink-0 ${EVENT_COLORS[ev.type] ?? "text-neutral-300"}`}>
              {ev.type}
            </span>

            {/* Args */}
            <span className="text-xs text-neutral-400 font-mono truncate">
              {formatArgs(ev)}
            </span>

            {/* Tx link */}
            {ev.txHash && (
              <a
                href={`${BASESCAN}/tx/${ev.txHash}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-neutral-600 hover:text-blue-400 whitespace-nowrap shrink-0 font-mono transition-colors"
              >
                {ev.txHash.slice(0, 8)}…
              </a>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
