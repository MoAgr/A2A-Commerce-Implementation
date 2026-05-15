"use client";

import { motion } from "framer-motion";
import type { NodeState } from "@/lib/flow-choreography";

interface Props {
  cx: number;
  cy: number;
  state: NodeState;
}

const W = 400;
const H = 54;

const COLORS: Record<NodeState, { stroke: string; fill: string; label: string; sub: string }> = {
  idle:     { stroke: "#333333", fill: "#111111", label: "#6b7280", sub: "#4b5563" },
  active:   { stroke: "#a855f7", fill: "#1a0a2e", label: "#d8b4fe", sub: "#c084fc" },
  rejected: { stroke: "#333333", fill: "#111111", label: "#6b7280", sub: "#4b5563" },
  error:    { stroke: "#333333", fill: "#111111", label: "#6b7280", sub: "#4b5563" },
};

const GLOW: Record<NodeState, string> = {
  idle:     "none",
  active:   "drop-shadow(0 0 12px rgba(168,85,247,0.5))",
  rejected: "none",
  error:    "none",
};

export default function RegistryNode({ cx, cy, state }: Props) {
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
        x={cx} y={cy - 8}
        textAnchor="middle"
        fontSize={15}
        fontWeight={700}
        fontFamily="monospace"
        animate={{ fill: c.label }}
        transition={{ duration: 0.3 }}
      >
        Reputation Registry
      </motion.text>

      <motion.text
        x={cx} y={cy + 10}
        textAnchor="middle"
        fontSize={11}
        fontFamily="monospace"
        animate={{ fill: c.sub }}
        transition={{ duration: 0.3 }}
      >
        ERC-8004 · on-chain feedback
      </motion.text>
    </motion.g>
  );
}
