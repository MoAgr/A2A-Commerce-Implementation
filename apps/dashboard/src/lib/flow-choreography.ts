// Pure mapping: StreamedEvent[] → ChoreographyState
// Happy-path only (v1). TradeReclaimed/TradeCancelled move escrow to "error" state
// but do not play token animations. Failure paths are handled by the operations dashboard.

import type { StreamedEvent, GatingDecision } from "./eventStore";

// ─── Types ────────────────────────────────────────────────────────────────────

export type NodeState = "idle" | "active" | "rejected" | "error";

export type EdgeId =
  | "buyer-escrow"
  | "escrow-sellerA"           // task channel: escrow → seller at TradeFunded
  | "escrow-sellerA-release"   // payment: escrow releases USDC to seller at TradeSettled
  | "sellerA-buyer"            // deliverable: seller → buyer at TaskDelivered
  | "sellerA-escrow-confirm"   // confirm/release request: seller → escrow at TaskDelivered
  | "buyer-sellerA-probe"
  | "buyer-sellerB-probe"
  | "buyer-registry-sellerA-probe"   // reputation lookup: buyer → registry for sellerA
  | "buyer-registry-sellerB-probe";  // reputation lookup: buyer → registry for sellerB

export type TokenKind =
  | "usdc-fund"        // Buyer → Escrow
  | "usdc-settle"      // Escrow → SellerA
  | "x402-response"    // SellerA → Buyer: payment-required response before trade
  | "deliverable"      // SellerA → Buyer
  | "feedback-starred"
  | "feedback-successRate"
  | "feedback-responseTime";

export interface TokenDirective {
  id: string;
  kind: TokenKind;
  // label shown on the token during travel
  label: string;
}

export type Phase =
  | "idle"
  | "gating"
  | "trade-active"
  | "trade-settled"
  | "resetting";

export interface ChoreographyState {
  phase: Phase;
  tradeId: string | null;
  escrowAmount: string;       // formatted USDC string, e.g. "0.10 USDC"
  sellerAAgentId: string;
  sellerBAgentId: string;

  // Node visual states
  buyerState: NodeState;
  sellerAState: NodeState;
  sellerBState: NodeState;
  escrowState: NodeState;
  registryState: NodeState;

  // Reputation badges shown on seller nodes
  sellerARepLabel: string;   // e.g. "PASS 94%"
  sellerBRepLabel: string;   // e.g. "FAIL 42%"

  // Dynamic status lines shown inside nodes
  sellerAWorkLabel: string;  // e.g. "summarizing…" while task is in progress
  buyerScoreLabel: string;   // e.g. "score 100" after settlement

  // Permanent edges (buyer-escrow, sellerA-buyer) — stay once drawn
  activeEdges: Set<EdgeId>;

  // The single rotating edge between sellerA and escrow.
  // Replaces itself on each lifecycle step — only one is shown at a time.
  sellerEscrowEdge: EdgeId | null;

  // Dashed probe edges currently animating
  probeEdges: Set<EdgeId>;

  // Tokens currently traveling (FlowCanvas dequeues and animates)
  pendingTokens: TokenDirective[];

  // How many NewFeedback events have landed for the current trade
  feedbackCount: number;

  // Whether the hold-then-reset timer has been requested
  resetRequested: boolean;
}

// ─── Initial state ────────────────────────────────────────────────────────────

export function makeInitialState(
  sellerAAgentId: string,
  sellerBAgentId: string
): ChoreographyState {
  return {
    phase: "idle",
    tradeId: null,
    escrowAmount: "",
    sellerAAgentId,
    sellerBAgentId,
    buyerState: "idle",
    sellerAState: "idle",
    sellerBState: "idle",
    escrowState: "idle",
    registryState: "idle",
    sellerARepLabel: "",
    sellerBRepLabel: "",
    sellerAWorkLabel: "",
    buyerScoreLabel: "",
    activeEdges: new Set(),
    sellerEscrowEdge: null,
    probeEdges: new Set(),
    pendingTokens: [],
    feedbackCount: 0,
    resetRequested: false,
  };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

let tokenSeq = 0;
function nextTokenId(): string {
  return `tok-${++tokenSeq}`;
}

function fmtUsdc(atomicStr: string): string {
  const n = Number(atomicStr) / 1e6;
  return `${n.toFixed(2)} USDC`;
}

function clone(s: ChoreographyState): ChoreographyState {
  return {
    ...s,
    activeEdges: new Set(s.activeEdges),
    probeEdges: new Set(s.probeEdges),
    pendingTokens: [...s.pendingTokens],
  };
}

// ─── Main reducer ─────────────────────────────────────────────────────────────

export function advanceChoreography(
  state: ChoreographyState,
  event: StreamedEvent
): ChoreographyState {
  const s = clone(state);
  const a = event.args as Record<string, unknown>;

  switch (event.type) {
    case "GatingDecision": {
      const d = a as unknown as GatingDecision;
      s.phase = "gating";

      if (d.sellerAgentId === s.sellerAAgentId) {
        // Buyer first reads reputation from the registry, then probes seller
        s.probeEdges.add("buyer-registry-sellerA-probe");
        s.probeEdges.add("buyer-sellerA-probe");
        s.registryState = "active";
        if (d.passed) {
          s.sellerAState = "active";
          s.sellerARepLabel = `PASS ${Math.round(d.observedRateBps / 100)}%`;
        } else {
          s.sellerAState = "rejected";
          s.sellerARepLabel = `FAIL ${Math.round(d.observedRateBps / 100)}%`;
        }
      }

      if (d.sellerAgentId === s.sellerBAgentId) {
        s.probeEdges.add("buyer-registry-sellerB-probe");
        s.probeEdges.add("buyer-sellerB-probe");
        s.registryState = "active";
        if (d.passed) {
          s.sellerBState = "active";
          s.sellerBRepLabel = `PASS ${Math.round(d.observedRateBps / 100)}%`;
        } else {
          s.sellerBState = "rejected";
          s.sellerBRepLabel = `FAIL ${Math.round(d.observedRateBps / 100)}%`;
        }
      }

      s.buyerState = "active";
      break;
    }

    case "TradeCreated": {
      s.phase = "trade-active";
      s.tradeId = String(a["tradeId"] ?? "");
      s.escrowAmount = fmtUsdc(String(a["amount"] ?? "0"));
      s.escrowState = "active";
      s.buyerState = "active";
      s.activeEdges.add("buyer-escrow");
      // Probe edges clear once trade is real
      s.probeEdges.clear();
      // SellerA sends x402 payment-required response to buyer before trade is funded
      s.pendingTokens.push({
        id: nextTokenId(),
        kind: "x402-response",
        label: "402 payment required",
      });
      break;
    }

    case "TradeFunded": {
      // Show "ack task" arc — seller starts work; only one sellerEscrow edge at a time
      s.sellerEscrowEdge = "escrow-sellerA";
      s.sellerAWorkLabel = "working on task";
      s.pendingTokens.push({
        id: nextTokenId(),
        kind: "usdc-fund",
        label: s.escrowAmount,
      });
      break;
    }

    case "TaskAcknowledged": {
      // On-chain ack fires after work is done — no visual change needed
      break;
    }

    case "TaskDelivered": {
      s.sellerAWorkLabel = "delivered ✓";
      // Swap to confirm-release arc; ack arc disappears
      s.sellerEscrowEdge = "sellerA-escrow-confirm";
      // Deliverable to buyer is a separate permanent edge
      s.activeEdges.add("sellerA-buyer");
      s.pendingTokens.push({
        id: nextTokenId(),
        kind: "deliverable",
        label: "deliverable",
      });
      break;
    }

    case "TradeSettled": {
      s.phase = "trade-settled";
      const score = a["finalScore"] !== undefined ? String(a["finalScore"]) : "";
      s.buyerScoreLabel = score ? `score ${score}` : "";
      // Swap to release-funds arc; confirm arc disappears
      s.sellerEscrowEdge = "escrow-sellerA-release";
      s.pendingTokens.push({
        id: nextTokenId(),
        kind: "usdc-settle",
        label: s.escrowAmount,
      });
      s.escrowState = "idle";
      s.escrowAmount = "";
      break;
    }

    case "TradeReclaimed":
    case "TradeCancelled": {
      s.escrowState = "error";
      s.phase = "trade-settled"; // triggers reset path
      s.resetRequested = true;
      break;
    }

    case "NewFeedback": {
      s.feedbackCount += 1;
      s.registryState = "active";

      const tag = String(a["tag1"] ?? "");
      const val = String(a["value"] ?? "");

      let kind: TokenKind = "feedback-successRate";
      let label = `${tag} ${val}`;
      if (tag === "starred") {
        kind = "feedback-starred";
        label = `starred ${val}`;
      } else if (tag === "responseTime") {
        kind = "feedback-responseTime";
        label = `responseTime ${val}ms`;
      }

      s.pendingTokens.push({ id: nextTokenId(), kind, label });

      // After 3 feedback entries, request the hold-then-reset
      if (s.feedbackCount >= 3) {
        s.resetRequested = true;
      }
      break;
    }
  }

  return s;
}

// Called by FlowCanvas after the reset timer fires
export function resetState(s: ChoreographyState): ChoreographyState {
  return {
    ...makeInitialState(s.sellerAAgentId, s.sellerBAgentId),
  };
}

// Called by FlowCanvas once a probe edge's animation completes
export function clearProbeEdge(
  s: ChoreographyState,
  edge: EdgeId
): ChoreographyState {
  const next = clone(s);
  next.probeEdges.delete(edge);
  return next;
}

// Called by FlowCanvas after it dequeues and starts a token animation
export function consumeToken(
  s: ChoreographyState,
  tokenId: string
): ChoreographyState {
  const next = clone(s);
  next.pendingTokens = next.pendingTokens.filter((t) => t.id !== tokenId);
  return next;
}
