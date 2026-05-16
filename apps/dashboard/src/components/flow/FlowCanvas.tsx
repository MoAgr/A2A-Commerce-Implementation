"use client";

// v1: happy-path choreography only.
// Failure paths (TradeReclaimed, TradeCancelled) dim the Escrow node to red
// but do not play token animations — see flow-choreography.ts.

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import Link from "next/link";
import { useEventStream } from "@/lib/events-client";
import type { StreamedEvent } from "@/lib/events-client";
import {
  makeInitialState,
  advanceChoreography,
  resetState,
  clearProbeEdge,
  consumeToken,
  type ChoreographyState,
  type EdgeId,
  type TokenKind,
} from "@/lib/flow-choreography";
import AgentNode from "./nodes/AgentNode";
import EscrowNode from "./nodes/EscrowNode";
import RegistryNode from "./nodes/RegistryNode";
import FlowEdge from "./FlowEdge";
import UsdcToken from "./tokens/UsdcToken";
import DeliverableToken from "./tokens/DeliverableToken";
import FeedbackBadge from "./tokens/FeedbackBadge";
import X402Token from "./tokens/X402Token";

// ─── Canvas geometry (1280 × 720 SVG user units) ─────────────────────────────

const VW = 1280;
const VH = 720;

// Node centers — pulled inward so nothing clips at screen edges
const N = {
  sellerA:  { x: 300,  y: 150 },
  sellerB:  { x: 980,  y: 150 },
  escrow:   { x: 640,  y: 310 },
  buyer:    { x: 640,  y: 490 },
  registry: { x: 640,  y: 640 },
};

// ─── Geometry helpers ─────────────────────────────────────────────────────────

function line(a: { x: number; y: number }, b: { x: number; y: number }): string {
  return `M ${a.x} ${a.y} L ${b.x} ${b.y}`;
}

function curve(
  a: { x: number; y: number },
  b: { x: number; y: number },
  cpOffset: { dx: number; dy: number }
): string {
  const cpx = (a.x + b.x) / 2 + cpOffset.dx;
  const cpy = (a.y + b.y) / 2 + cpOffset.dy;
  return `M ${a.x} ${a.y} Q ${cpx} ${cpy} ${b.x} ${b.y}`;
}

// Midpoint of a quadratic bezier at t=0.5
function bezierMid(
  a: { x: number; y: number },
  b: { x: number; y: number },
  cpOffset: { dx: number; dy: number }
): { x: number; y: number } {
  const cpx = (a.x + b.x) / 2 + cpOffset.dx;
  const cpy = (a.y + b.y) / 2 + cpOffset.dy;
  // B(0.5) = 0.25*a + 0.5*cp + 0.25*b
  return {
    x: 0.25 * a.x + 0.5 * cpx + 0.25 * b.x,
    y: 0.25 * a.y + 0.5 * cpy + 0.25 * b.y,
  };
}

function lineMid(
  a: { x: number; y: number },
  b: { x: number; y: number }
): { x: number; y: number } {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

// ─── Edge paths ───────────────────────────────────────────────────────────────

// Control points are absolute coordinates of the bezier midpoint,
// not offsets — gives precise control over where each arc travels.
// We use cubic bezier (two control points) for escrow↔sellerA arcs
// so we can force them into fully separate screen regions.

// Helper: cubic bezier path string
function cubic(
  a: { x: number; y: number },
  cp1: { x: number; y: number },
  cp2: { x: number; y: number },
  b: { x: number; y: number }
): string {
  return `M ${a.x} ${a.y} C ${cp1.x} ${cp1.y}, ${cp2.x} ${cp2.y}, ${b.x} ${b.y}`;
}

// Midpoint of a cubic bezier at t=0.5
function cubicMid(
  a: { x: number; y: number },
  cp1: { x: number; y: number },
  cp2: { x: number; y: number },
  b: { x: number; y: number }
): { x: number; y: number } {
  // B(0.5) = (1/8)(a + 3*cp1 + 3*cp2 + b)
  return {
    x: (a.x + 3 * cp1.x + 3 * cp2.x + b.x) / 8,
    y: (a.y + 3 * cp1.y + 3 * cp2.y + b.y) / 8,
  };
}

// ── Arc definitions — each routed through a distinct screen region ────────────

// "ack task": escrow → sellerA, bows left through mid-canvas — label in open left space
const ARC_ACK = {
  cp1: { x: 100, y: 400 },   // leaves escrow heading hard left-down
  cp2: { x: 80,  y: 250 },   // arrives at sellerA from below-left
};

// "release funds": escrow → sellerA, bows right through right side of canvas
const ARC_RELEASE = {
  cp1: { x: 1100, y: 250 },  // leaves escrow heading right
  cp2: { x:  900, y: 150 },  // arrives at sellerA from the right
};

// "confirm release": sellerA → escrow, mirrors release-funds arc through the right side
// Never shown at the same time as release-funds so sharing the same region is fine
const ARC_CONFIRM = {
  cp1: { x: 900, y: 150 },   // leaves sellerA heading right
  cp2: { x: 1100, y: 280 },  // arrives at escrow from upper-right
};

const CP = {
  "sellerA-buyer":                  { dx: -120, dy:   60 },
  "buyer-sellerA-probe":            { dx: -140, dy:  -80 },
  "buyer-sellerB-probe":            { dx:  140, dy:  -80 },
  "buyer-registry-sellerA-probe":   { dx:  -80, dy:   60 },
  "buyer-registry-sellerB-probe":   { dx:   80, dy:   60 },
};

const EDGE_PATHS: Record<string, string> = {
  "buyer-escrow":                   line(N.buyer,    N.escrow),
  "escrow-sellerA":                 cubic(N.escrow,  ARC_ACK.cp1,     ARC_ACK.cp2,     N.sellerA),
  "escrow-sellerA-release":         cubic(N.escrow,  ARC_RELEASE.cp1, ARC_RELEASE.cp2, N.sellerA),
  "sellerA-escrow-confirm":         cubic(N.sellerA, ARC_CONFIRM.cp1, ARC_CONFIRM.cp2, N.escrow),
  "sellerA-buyer":                  curve(N.sellerA, N.buyer,    CP["sellerA-buyer"]!),
  "buyer-sellerA-probe":            curve(N.buyer,   N.sellerA,  CP["buyer-sellerA-probe"]!),
  "buyer-sellerB-probe":            curve(N.buyer,   N.sellerB,  CP["buyer-sellerB-probe"]!),
  "buyer-registry-sellerA-probe":   curve(N.buyer,   N.registry, CP["buyer-registry-sellerA-probe"]!),
  "buyer-registry-sellerB-probe":   curve(N.buyer,   N.registry, CP["buyer-registry-sellerB-probe"]!),
  "token-buyer-escrow":             line(N.buyer,    N.escrow),
  "token-escrow-sellerA":           cubic(N.escrow,  ARC_RELEASE.cp1, ARC_RELEASE.cp2, N.sellerA),
  "token-sellerA-buyer":            curve(N.sellerA, N.buyer,    CP["sellerA-buyer"]!),
  "token-sellerA-buyer-x402":       curve(N.sellerA, N.buyer,    { dx: 120, dy: 60 }),
  "token-buyer-registry":           line(N.buyer,    N.registry),
};

// Label positions — each at its arc's visual midpoint, nudged perpendicular to the line
const EDGE_LABEL_POS: Record<string, { x: number; y: number }> = {
  // Right of the buyer→escrow vertical line
  "buyer-escrow":           { x: lineMid(N.buyer, N.escrow).x + 60, y: lineMid(N.buyer, N.escrow).y },
  // "ack task" — above and left of Escrow node, clear of the box
  "escrow-sellerA":         { x: N.escrow.x - 160, y: N.escrow.y - 50 },
  // "release funds" bows right — label below the arc's rightward peak, away from SellerB node
  "escrow-sellerA-release": { x: cubicMid(N.escrow,  ARC_RELEASE.cp1, ARC_RELEASE.cp2, N.sellerA).x, y: cubicMid(N.escrow,  ARC_RELEASE.cp1, ARC_RELEASE.cp2, N.sellerA).y + 40 },
  // "confirm release" mirrors release-funds region — label same style, below arc peak
  "sellerA-escrow-confirm": { x: cubicMid(N.sellerA, ARC_CONFIRM.cp1, ARC_CONFIRM.cp2, N.escrow).x, y: cubicMid(N.sellerA, ARC_CONFIRM.cp1, ARC_CONFIRM.cp2, N.escrow).y + 40 },
  // "deliverable" bows left — label well to the left
  "sellerA-buyer":          { x: bezierMid(N.sellerA, N.buyer, CP["sellerA-buyer"]!).x - 70, y: bezierMid(N.sellerA, N.buyer, CP["sellerA-buyer"]!).y },
};

const EDGE_LABELS: Record<string, string> = {
  "buyer-escrow":           "create trade",
  "escrow-sellerA":         "ack task",
  "escrow-sellerA-release": "release funds",
  "sellerA-escrow-confirm": "confirm release",
  "sellerA-buyer":          "deliverable",
};

// ─── Token path resolver ──────────────────────────────────────────────────────

function tokenPath(kind: TokenKind): string {
  switch (kind) {
    case "usdc-fund":           return EDGE_PATHS["token-buyer-escrow"]!;
    case "usdc-settle":         return EDGE_PATHS["token-escrow-sellerA"]!;
    case "x402-response":       return EDGE_PATHS["token-sellerA-buyer-x402"]!;
    case "deliverable":         return EDGE_PATHS["token-sellerA-buyer"]!;
    case "feedback-starred":
    case "feedback-successRate":
    case "feedback-responseTime":
      return EDGE_PATHS["token-buyer-registry"]!;
  }
}

// ─── Live token state ─────────────────────────────────────────────────────────

interface LiveToken {
  id: string;
  kind: TokenKind;
  label: string;
}

// ─── Main component ───────────────────────────────────────────────────────────

interface Props {
  escrow: string;
  agents: {
    buyer:   { agentId: string; wallet: string };
    sellerA: { agentId: string; wallet: string };
    sellerB: { agentId: string; wallet: string };
  };
  seedEvents: StreamedEvent[];
}

export default function FlowCanvas({ escrow, agents, seedEvents }: Props) {
  const { events, connected } = useEventStream(seedEvents);

  const [choreo, setChoreo] = useState<ChoreographyState>(() =>
    makeInitialState(agents.sellerA.agentId, agents.sellerB.agentId)
  );
  const [liveTokens, setLiveTokens] = useState<LiveToken[]>([]);

  const processedRef = useRef<Set<string>>(new Set());
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Process new events sequentially
  useEffect(() => {
    for (const ev of events) {
      if (processedRef.current.has(ev.id)) continue;
      processedRef.current.add(ev.id);
      setChoreo((prev) => advanceChoreography(prev, ev));
    }
  }, [events]);

  // Dequeue pending tokens
  useEffect(() => {
    if (choreo.pendingTokens.length === 0) return;
    const toAdd = choreo.pendingTokens;
    setChoreo((prev) => {
      let next = prev;
      for (const t of toAdd) next = consumeToken(next, t.id);
      return next;
    });
    setLiveTokens((prev) => [
      ...prev,
      ...toAdd.map((t) => ({ id: t.id, kind: t.kind, label: t.label })),
    ]);
  }, [choreo.pendingTokens]);

  // Clear probe edges after animation completes (~1.1s)
  useEffect(() => {
    const edges = Array.from(choreo.probeEdges) as EdgeId[];
    if (edges.length === 0) return;
    const timer = setTimeout(() => {
      setChoreo((prev) => {
        let next = prev;
        for (const e of edges) next = clearProbeEdge(next, e);
        return next;
      });
    }, 1200);
    return () => clearTimeout(timer);
  }, [choreo.probeEdges.size]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset after 3s hold
  useEffect(() => {
    if (!choreo.resetRequested) return;
    if (resetTimerRef.current) return;
    resetTimerRef.current = setTimeout(() => {
      resetTimerRef.current = null;
      setChoreo((prev) => resetState(prev));
      setLiveTokens([]);
      processedRef.current.clear();
    }, 3000);
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, [choreo.resetRequested]);

  function removeToken(id: string) {
    setLiveTokens((prev) => prev.filter((t) => t.id !== id));
  }

  const escrowShort = `${escrow.slice(0, 6)}…${escrow.slice(-4)}`;

  return (
    <div className="relative w-screen h-screen bg-[#0a0a0a] overflow-hidden">
      {/* Back link */}
      <Link
        href="/"
        className="absolute top-3 left-4 text-[10px] font-mono text-neutral-700 hover:text-neutral-500 transition-colors z-10"
      >
        ← dashboard
      </Link>

      {/* Status strip — top right */}
      <div className="absolute top-3 right-4 text-[10px] font-mono text-neutral-600 flex items-center gap-4 z-10">
        <span>escrow <span className="text-neutral-500">{escrowShort}</span></span>
        <span>Base Sepolia</span>
        <span className="flex items-center gap-1.5">
          <span className={`w-1.5 h-1.5 rounded-full ${connected ? "bg-green-600" : "bg-neutral-700"}`} />
          {connected ? "live" : "connecting…"}
        </span>
      </div>

      {/* SVG canvas */}
      <svg
        viewBox={`0 0 ${VW} ${VH}`}
        width="100%"
        height="100%"
        xmlns="http://www.w3.org/2000/svg"
        style={{ fontFamily: "'JetBrains Mono', 'Fira Mono', monospace" }}
      >
        <defs>
          <marker id="arrowMuted" markerWidth={10} markerHeight={10} refX={8} refY={3.5} orient="auto">
            <path d="M0,0 L0,7 L10,3.5 z" fill="#404040" />
          </marker>
          <marker id="arrowActive" markerWidth={10} markerHeight={10} refX={8} refY={3.5} orient="auto">
            <path d="M0,0 L0,7 L10,3.5 z" fill="#525252" />
          </marker>
        </defs>

        {/* ── Permanent edges (buyer-escrow, sellerA-buyer) ── */}
        {Array.from(choreo.activeEdges).map((eid) => (
          <g key={eid}>
            <FlowEdge id={eid} d={EDGE_PATHS[eid] ?? ""} color="#404040" drawIn />
            {EDGE_LABEL_POS[eid] && (
              <text
                x={EDGE_LABEL_POS[eid]!.x}
                y={EDGE_LABEL_POS[eid]!.y}
                textAnchor="middle"
                fontSize={12}
                fill="#6b7280"
                fontFamily="monospace"
              >
                {EDGE_LABELS[eid] ?? ""}
              </text>
            )}
          </g>
        ))}

        {/* ── Rotating sellerA↔escrow edge — one at a time, fades in/out on swap ── */}
        {choreo.sellerEscrowEdge && (() => {
          const eid = choreo.sellerEscrowEdge!;
          return (
            <motion.g
              key={eid}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.4 }}
            >
              <FlowEdge id={eid} d={EDGE_PATHS[eid] ?? ""} color="#404040" drawIn />
              {EDGE_LABEL_POS[eid] && (
                <text
                  x={EDGE_LABEL_POS[eid]!.x}
                  y={EDGE_LABEL_POS[eid]!.y}
                  textAnchor="middle"
                  fontSize={12}
                  fill="#6b7280"
                  fontFamily="monospace"
                >
                  {EDGE_LABELS[eid] ?? ""}
                </text>
              )}
            </motion.g>
          );
        })()}

        {/* ── Probe edges ── */}
        {Array.from(choreo.probeEdges).map((eid) => (
          <FlowEdge
            key={`probe-${eid}`}
            id={`probe-${eid}`}
            d={EDGE_PATHS[eid] ?? ""}
            dashed
            color="#737373"
          />
        ))}

        {/* ── Live tokens ── */}
        {liveTokens.map((tok) => {
          const path = tokenPath(tok.kind);
          if (tok.kind === "usdc-fund" || tok.kind === "usdc-settle") {
            return (
              <UsdcToken
                key={tok.id}
                pathD={path}
                label={tok.label}
                onComplete={() => removeToken(tok.id)}
              />
            );
          }
          if (tok.kind === "x402-response") {
            return (
              <X402Token
                key={tok.id}
                pathD={path}
                onComplete={() => removeToken(tok.id)}
              />
            );
          }
          if (tok.kind === "deliverable") {
            return (
              <DeliverableToken
                key={tok.id}
                pathD={path}
                onComplete={() => removeToken(tok.id)}
              />
            );
          }
          return (
            <FeedbackBadge
              key={tok.id}
              pathD={path}
              kind={tok.kind}
              label={tok.label}
              onComplete={() => removeToken(tok.id)}
            />
          );
        })}

        {/* ── Nodes (rendered last so they sit above edges) ── */}
        <AgentNode
          cx={N.sellerA.x}
          cy={N.sellerA.y}
          label="Seller A"
          sublabel={`agentId ${agents.sellerA.agentId}`}
          repLabel={choreo.sellerARepLabel || undefined}
          workLabel={choreo.sellerAWorkLabel || undefined}
          state={choreo.sellerAState}
        />

        <AgentNode
          cx={N.sellerB.x}
          cy={N.sellerB.y}
          label="Seller B"
          sublabel={`agentId ${agents.sellerB.agentId}`}
          repLabel={choreo.sellerBRepLabel || undefined}
          state={choreo.sellerBState}
        />

        <EscrowNode
          cx={N.escrow.x}
          cy={N.escrow.y}
          tradeId={choreo.tradeId}
          amount={choreo.escrowAmount}
          state={choreo.escrowState}
        />

        <AgentNode
          cx={N.buyer.x}
          cy={N.buyer.y}
          label="Buyer"
          sublabel={`agentId ${agents.buyer.agentId}`}
          workLabel={choreo.buyerScoreLabel || undefined}
          state={choreo.buyerState}
        />

        <RegistryNode
          cx={N.registry.x}
          cy={N.registry.y}
          state={choreo.registryState}
        />
      </svg>
    </div>
  );
}
