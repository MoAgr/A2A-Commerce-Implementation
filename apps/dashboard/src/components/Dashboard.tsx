"use client";

import { useEffect, useRef, useState } from "react";
import AgentCard from "./AgentCard";
import EventFeed from "./EventFeed";
import {
  useEventStream,
  useAgentActivity,
  useGatingDecisions,
  useEventFeed,
} from "@/lib/events-client";
import type { StreamedEvent } from "@/lib/events-client";

const BASESCAN = "https://sepolia.basescan.org";

interface AgentInfo {
  agentId: string;
  wallet: string;
}

interface RepSummary {
  count: string;
  value: string;
  decimals: number;
}

interface Props {
  escrow: string;
  agents: {
    buyer: AgentInfo;
    sellerA: AgentInfo;
    sellerB: AgentInfo;
  };
  blockNumber: string;
  nextTradeId: string;
  reputation: {
    sellerA: RepSummary;
    sellerB: RepSummary;
  };
  seedEvents: StreamedEvent[];
}

interface Balances {
  buyer: string;
  sellerA: string;
  sellerB: string;
}

const STACK_BADGES = ["ERC-7715", "ERC-7730", "AgentKit", "CDP Smart Wallets"];

function shortAddr(addr: string) {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function computeDelta(current: string, baseline: string): string {
  const diff = BigInt(current) - BigInt(baseline);
  return diff >= BigInt(0) ? `+${diff.toString()}` : diff.toString();
}

export default function Dashboard({
  escrow,
  agents,
  nextTradeId,
  reputation,
  seedEvents,
}: Omit<Props, "blockNumber">) {
  const { events, connected } = useEventStream(seedEvents);

  const buyerActivity   = useAgentActivity(events, agents.buyer.agentId,   "buyer",   agents.buyer.agentId,   agents.sellerA.agentId, agents.sellerB.agentId);
  const sellerAActivity = useAgentActivity(events, agents.sellerA.agentId, "sellerA", agents.buyer.agentId,   agents.sellerA.agentId, agents.sellerB.agentId);
  const sellerBActivity = useAgentActivity(events, agents.sellerB.agentId, "sellerB", agents.buyer.agentId,   agents.sellerA.agentId, agents.sellerB.agentId);

  const gatingDecisions = useGatingDecisions(events);
  const feed = useEventFeed(events);

  const [balances, setBalances] = useState<Balances>({ buyer: "0", sellerA: "0", sellerB: "0" });
  const baselineRef = useRef<Balances | null>(null);
  const prevTradeCountRef = useRef(0);

  useEffect(() => {
    async function fetchBalances() {
      try {
        const res = await fetch("/api/balances");
        if (!res.ok) return;
        const data = (await res.json()) as Balances;
        setBalances(data);
      } catch {
        // best-effort
      }
    }

    fetchBalances();
    const interval = setInterval(fetchBalances, 10_000);
    return () => clearInterval(interval);
  }, []);

  // Snapshot baseline when a new trade starts (TradeCreated)
  const tradeCount = events.filter((e) => e.type === "TradeCreated").length;
  useEffect(() => {
    if (tradeCount > prevTradeCountRef.current) {
      prevTradeCountRef.current = tradeCount;
      baselineRef.current = balances;
    }
  }, [tradeCount, balances]);

  const baseline = baselineRef.current;
  const buyerDelta   = baseline ? computeDelta(balances.buyer,   baseline.buyer)   : undefined;
  const sellerADelta = baseline ? computeDelta(balances.sellerA, baseline.sellerA) : undefined;
  const sellerBDelta = baseline ? computeDelta(balances.sellerB, baseline.sellerB) : undefined;

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100">
      {/* Top bar */}
      <header className="border-b border-neutral-800 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <h1 className="text-sm font-semibold tracking-wide text-neutral-100">
            Reputation-Gated Agent Escrow
          </h1>
          <span className="text-xs text-neutral-500">Base Sepolia</span>
          <div className="flex items-center gap-1.5">
            {STACK_BADGES.map((badge) => (
              <span
                key={badge}
                className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-neutral-700 text-neutral-500 bg-neutral-900"
              >
                {badge}
              </span>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-6 text-xs text-neutral-500 font-mono">
          <span>
            escrow:{" "}
            <a
              href={`${BASESCAN}/address/${escrow}`}
              target="_blank"
              rel="noreferrer"
              className="text-neutral-300 hover:text-blue-400 transition-colors"
            >
              {shortAddr(escrow)}
            </a>
          </span>
          <span>nextTradeId: <span className="text-neutral-300">{nextTradeId}</span></span>
          <span className="flex items-center gap-1.5">
            <span className={`w-1.5 h-1.5 rounded-full ${connected ? "bg-green-500" : "bg-neutral-600"}`} />
            {connected ? "live" : "connecting…"}
          </span>
        </div>
      </header>

      <main className="px-6 py-6 flex flex-col gap-6">
        {/* Agent cards */}
        <section>
          <div className="text-xs text-neutral-500 uppercase tracking-widest mb-3">Agents</div>
          <div className="grid grid-cols-3 gap-4">
            <AgentCard
              role="buyer"
              agentId={agents.buyer.agentId}
              wallet={agents.buyer.wallet}
              activity={buyerActivity}
              gatingDecisions={gatingDecisions}
              usdcBalance={balances.buyer}
              usdcDelta={buyerDelta}
            />
            <AgentCard
              role="sellerA"
              agentId={agents.sellerA.agentId}
              wallet={agents.sellerA.wallet}
              activity={sellerAActivity}
              repSummary={{ count: reputation.sellerA.count, value: reputation.sellerA.value }}
              usdcBalance={balances.sellerA}
              usdcDelta={sellerADelta}
            />
            <AgentCard
              role="sellerB"
              agentId={agents.sellerB.agentId}
              wallet={agents.sellerB.wallet}
              activity={sellerBActivity}
              repSummary={{ count: reputation.sellerB.count, value: reputation.sellerB.value }}
              gatingDecisions={gatingDecisions}
              usdcBalance={balances.sellerB}
              usdcDelta={sellerBDelta}
            />
          </div>
        </section>

        {/* Event feed */}
        <section>
          <EventFeed events={feed} />
        </section>
      </main>
    </div>
  );
}
