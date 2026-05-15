"use client";

import { motion } from "framer-motion";
import type { NodeState } from "@/lib/flow-choreography";

interface Props {
  cx: number;
  cy: number;
  tradeId: string | null;
  amount: string;
  state: NodeState;
}

const W = 220;
const H = 72;

const COLORS: Record<NodeState, { stroke: string; fill: string; label: string; sub: string }> = {
  idle:     { stroke: "#333333", fill: "#111111", label: "#6b7280", sub: "#4b5563" },
  active:   { stroke: "#3b82f6", fill: "#0c1a2e", label: "#93c5fd", sub: "#60a5fa" },
  rejected: { stroke: "#ef4444", fill: "#1c0505", label: "#fca5a5", sub: "#f87171" },
  error:    { stroke: "#ef4444", fill: "#1c0505", label: "#fca5a5", sub: "#f87171" },
};

const GLOW: Record<NodeState, string> = {
  idle:     "none",
  active:   "drop-shadow(0 0 12px rgba(59,130,246,0.5))",
  rejected: "drop-shadow(0 0 10px rgba(239,68,68,0.5))",
  error:    "drop-shadow(0 0 10px rgba(239,68,68,0.5))",
};

export default function EscrowNode({ cx, cy, tradeId, amount, state }: Props) {
  const c = COLORS[state];
  const x = cx - W / 2;
  const y = cy - H / 2;

  return (
    <motion.g
      animate={{ filter: GLOW[state] }}
      transition={{ duration: 0.4 }}
    >
      <motion.rect
        x={x} y={y} width={W} height={H} rx={8} ry={8}
        animate={{ stroke: c.stroke, fill: c.fill }}
        transition={{ duration: 0.3 }}
        strokeWidth={1.5}
      />

      <motion.text
        x={cx} y={cy - 14}
        textAnchor="middle"
        fontSize={15}
        fontWeight={700}
        fontFamily="monospace"
        animate={{ fill: c.label }}
        transition={{ duration: 0.3 }}
      >
        Escrow
      </motion.text>

      <motion.text
        x={cx} y={cy + 5}
        textAnchor="middle"
        fontSize={11}
        fontFamily="monospace"
        animate={{ fill: c.sub }}
        transition={{ duration: 0.3 }}
      >
        {tradeId ? `trade #${tradeId}` : "ReputationGatedEscrow"}
      </motion.text>

      {amount && (
        <motion.text
          x={cx} y={cy + 22}
          textAnchor="middle"
          fontSize={12}
          fontWeight={600}
          fontFamily="monospace"
          animate={{ fill: c.sub }}
          transition={{ duration: 0.3 }}
        >
          {amount} locked
        </motion.text>
      )}
    </motion.g>
  );
}
