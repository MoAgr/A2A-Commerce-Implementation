// Server-side singleton: holds SSE client list, event log, and gating decisions.
// In Next.js dev the module is hot-reloaded — guard with globalThis to survive HMR.

export interface StreamedEvent {
  id: string;
  type:
    | "TradeCreated"
    | "TradeFunded"
    | "TaskAcknowledged"
    | "TaskDelivered"
    | "TradeSettled"
    | "TradeReclaimed"
    | "TradeCancelled"
    | "NewFeedback"
    | "GatingDecision";
  ts: number; // Date.now()
  blockNumber?: bigint;
  txHash?: `0x${string}`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  args: Record<string, any>;
}

export interface GatingDecision {
  sellerAgentId: string;
  observedRateBps: number;
  observedCount: number;
  thresholdBps: number;
  passed: boolean;
  reason: string;
  ts: number;
}

interface Store {
  clients: Set<(event: StreamedEvent) => void>;
  events: StreamedEvent[];
  gatingDecisions: GatingDecision[];
  nextEventId: number;
}

const g = globalThis as typeof globalThis & { __dashboardStore?: Store };

if (!g.__dashboardStore) {
  g.__dashboardStore = {
    clients: new Set(),
    events: [],
    gatingDecisions: [],
    nextEventId: 1,
  };
}

const store = g.__dashboardStore;

export function addClient(fn: (event: StreamedEvent) => void): () => void {
  store.clients.add(fn);
  return () => store.clients.delete(fn);
}

export function broadcast(event: Omit<StreamedEvent, "id">): StreamedEvent {
  const full: StreamedEvent = {
    ...event,
    id: String(store.nextEventId++),
  };
  store.events.push(full);
  // Keep last 500 events in memory
  if (store.events.length > 500) store.events.shift();
  store.clients.forEach((fn) => fn(full));
  return full;
}

export function getRecentEvents(limit = 100): StreamedEvent[] {
  return store.events.slice(-limit);
}

export function addGatingDecision(d: GatingDecision): void {
  // Replace prior decision for same seller in same cycle
  const idx = store.gatingDecisions.findIndex(
    (g) => g.sellerAgentId === d.sellerAgentId && Date.now() - g.ts < 10 * 60 * 1000
  );
  if (idx >= 0) store.gatingDecisions[idx] = d;
  else store.gatingDecisions.push(d);
  broadcast({ type: "GatingDecision", ts: d.ts, args: d });
}

export function getGatingDecisions(): GatingDecision[] {
  return store.gatingDecisions;
}
