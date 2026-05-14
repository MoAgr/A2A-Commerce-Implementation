"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import type { StreamedEvent, GatingDecision } from "./eventStore";

export type { StreamedEvent, GatingDecision };

export interface TradeTimeline {
  tradeId: string;
  steps: Array<{
    state: string;
    ts: number; // Date.now() when event arrived
    txHash?: string;
  }>;
}

export interface AgentActivity {
  agentId: string;
  lastEvents: StreamedEvent[];
  currentTradeId: string | null;
  tradeState: string | null;
  timeline: TradeTimeline | null;
}

// Maps event type → trade state label
const TRADE_STATE_FROM_EVENT: Record<string, string> = {
  TradeCreated:     "Created",
  TradeFunded:      "Funded",
  TaskAcknowledged: "TaskOngoing",
  TaskDelivered:    "Delivered",
  TradeSettled:     "Settled",
  TradeReclaimed:   "Expired",
  TradeCancelled:   "Cancelled",
};

// Events that advance trade state but carry no agent IDs (matched via tradeId ownership map)
const LIFECYCLE_EVENTS = new Set(Object.keys(TRADE_STATE_FROM_EVENT));

interface TradeOwnership {
  buyerAgentId: string;
  sellerAgentId: string;
}

function buildOwnershipMap(events: StreamedEvent[]): Map<string, TradeOwnership> {
  const map = new Map<string, TradeOwnership>();
  for (const ev of events) {
    if (ev.type === "TradeCreated") {
      const tid = String(ev.args["tradeId"] ?? "");
      if (tid) {
        map.set(tid, {
          buyerAgentId: String(ev.args["buyerAgentId"] ?? ""),
          sellerAgentId: String(ev.args["sellerAgentId"] ?? ""),
        });
      }
    }
  }
  return map;
}

function deriveAgentActivity(
  agentId: string,
  role: "buyer" | "sellerA" | "sellerB",
  buyerAgentId: string,
  sellerAAgentId: string,
  sellerBAgentId: string,
  events: StreamedEvent[]
): AgentActivity {
  const ownershipMap = buildOwnershipMap(events);

  function isMyTrade(tradeId: string): boolean {
    const ownership = ownershipMap.get(tradeId);
    if (!ownership) return false;
    if (role === "buyer")   return ownership.buyerAgentId === buyerAgentId;
    if (role === "sellerA") return ownership.sellerAgentId === sellerAAgentId;
    if (role === "sellerB") return ownership.sellerAgentId === sellerBAgentId;
    return false;
  }

  const myEvents: StreamedEvent[] = [];
  // tradeId → ordered timeline steps
  const timelines = new Map<string, TradeTimeline>();
  let currentTradeId: string | null = null;
  let tradeState: string | null = null;

  for (const ev of events) {
    const a = ev.args;

    // Direct agent-ID match (TradeCreated, TradeFunded, NewFeedback, GatingDecision)
    const directBuyer   = role === "buyer"   && (String(a["buyerAgentId"] ?? "")  === buyerAgentId   || String(a["agentId"] ?? "") === buyerAgentId);
    const directSellerA = role === "sellerA" && (String(a["sellerAgentId"] ?? "") === sellerAAgentId || String(a["agentId"] ?? "") === sellerAAgentId);
    const directSellerB = role === "sellerB" && (String(a["sellerAgentId"] ?? "") === sellerBAgentId || String(a["agentId"] ?? "") === sellerBAgentId);
    const directMatch   = directBuyer || directSellerA || directSellerB;

    // Ownership-based match for events with only tradeId
    const tradeId = String(a["tradeId"] ?? "");
    const ownerMatch = tradeId && LIFECYCLE_EVENTS.has(ev.type) && isMyTrade(tradeId);

    // Buyer sees their own gating decisions
    const gatingMatch = ev.type === "GatingDecision" && role === "buyer";

    const relevant = directMatch || ownerMatch || gatingMatch;

    if (relevant) {
      myEvents.push(ev);

      // Advance trade state
      if (LIFECYCLE_EVENTS.has(ev.type) && tradeId) {
        currentTradeId = tradeId;
        tradeState = TRADE_STATE_FROM_EVENT[ev.type] ?? null;

        // Build timeline
        if (!timelines.has(tradeId)) {
          timelines.set(tradeId, { tradeId, steps: [] });
        }
        const tl = timelines.get(tradeId)!;
        const stepLabel = TRADE_STATE_FROM_EVENT[ev.type] ?? ev.type;
        if (!tl.steps.some((s) => s.state === stepLabel)) {
          tl.steps.push({ state: stepLabel, ts: ev.ts, txHash: ev.txHash });
        }
      }
    }
  }

  const timeline = currentTradeId ? (timelines.get(currentTradeId) ?? null) : null;

  return {
    agentId,
    lastEvents: myEvents.slice(-5),
    currentTradeId,
    tradeState,
    timeline,
  };
}

export function useEventStream(initialEvents: StreamedEvent[] = []) {
  const [events, setEvents] = useState<StreamedEvent[]>(initialEvents);
  const [connected, setConnected] = useState(false);
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    const es = new EventSource("/api/events");
    esRef.current = es;

    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);

    es.onmessage = (e: MessageEvent) => {
      try {
        const ev = JSON.parse(e.data as string) as StreamedEvent;
        setEvents((prev) => {
          if (prev.some((p) => p.id === ev.id)) return prev;
          return [...prev, ev];
        });
      } catch {
        // ignore malformed
      }
    };

    return () => {
      es.close();
      setConnected(false);
    };
  }, []);

  return { events, connected };
}

export function useAgentActivity(
  events: StreamedEvent[],
  agentId: string,
  role: "buyer" | "sellerA" | "sellerB",
  buyerAgentId: string,
  sellerAAgentId: string,
  sellerBAgentId: string
): AgentActivity {
  return deriveAgentActivity(agentId, role, buyerAgentId, sellerAAgentId, sellerBAgentId, events);
}

export function useGatingDecisions(events: StreamedEvent[]): GatingDecision[] {
  const decisions: GatingDecision[] = [];
  for (const ev of events) {
    if (ev.type === "GatingDecision") {
      const d = ev.args as GatingDecision;
      const idx = decisions.findIndex((x) => x.sellerAgentId === d.sellerAgentId);
      if (idx >= 0) decisions[idx] = d;
      else decisions.push(d);
    }
  }
  return decisions;
}

export function useEventFeed(events: StreamedEvent[]): StreamedEvent[] {
  return useCallback(() => [...events].reverse(), [events])();
}
