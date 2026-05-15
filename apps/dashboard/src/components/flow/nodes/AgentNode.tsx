"use client";

import { motion } from "framer-motion";
import type { NodeState } from "@/lib/flow-choreography";

interface Props {
  cx: number;
  cy: number;
  label: string;
  sublabel?: string;
  repLabel?: string;
  workLabel?: string;   // dynamic status line inside the node
  state: NodeState;
}

const W = 180;
const H = 68;

const COLORS: Record<NodeState, { stroke: string; fill: string; label: string; sub: string }> = {
  idle:     { stroke: "#333333", fill: "#111111", label: "#6b7280", sub: "#4b5563" },
  active:   { stroke: "#22c55e", fill: "#052e16", label: "#86efac", sub: "#4ade80" },
  rejected: { stroke: "#ef4444", fill: "#1c0505", label: "#fca5a5", sub: "#f87171" },
  error:    { stroke: "#ef4444", fill: "#1c0505", label: "#fca5a5", sub: "#f87171" },
};

const GLOW: Record<NodeState, string> = {
  idle:     "none",
  active:   "drop-shadow(0 0 10px rgba(34,197,94,0.5))",
  rejected: "drop-shadow(0 0 10px rgba(239,68,68,0.5))",
  error:    "drop-shadow(0 0 10px rgba(239,68,68,0.5))",
};

const REP_COLOR: Record<NodeState, string> = {
  idle:     "#6b7280",
  active:   "#22c55e",
  rejected: "#ef4444",
  error:    "#ef4444",
};

export default function AgentNode({ cx, cy, label, sublabel, repLabel, workLabel, state }: Props) {
  const c = COLORS[state];
  const x = cx - W / 2;
  const y = cy - H / 2;
  const isWorking = !!workLabel && !workLabel.includes("delivered") && !workLabel.includes("score");

  return (
    <motion.g
      animate={isWorking
        ? { filter: ["drop-shadow(0 0 8px rgba(34,197,94,0.5))", "drop-shadow(0 0 22px rgba(74,222,128,0.95))", "drop-shadow(0 0 8px rgba(34,197,94,0.5))"] }
        : { filter: GLOW[state] }
      }
      transition={isWorking
        ? { duration: 1.2, repeat: Infinity, ease: "easeInOut" }
        : { duration: 0.4 }
      }
    >
      {/* Box */}
      <motion.rect
        x={x} y={y} width={W} height={H} rx={8} ry={8}
        animate={isWorking
          ? { stroke: ["#22c55e", "#86efac", "#22c55e"], fill: ["#052e16", "#0a3d1a", "#052e16"], strokeWidth: [1.5, 3.5, 1.5] }
          : { stroke: c.stroke, fill: c.fill, strokeWidth: 1.5 }
        }
        transition={isWorking
          ? { duration: 1.2, repeat: Infinity, ease: "easeInOut" }
          : { duration: 0.3 }
        }
      />

      {/* Rejected X */}
      {state === "rejected" && (
        <g opacity={0.4}>
          <line x1={x + 10} y1={y + 10} x2={x + W - 10} y2={y + H - 10} stroke="#ef4444" strokeWidth={2} />
          <line x1={x + W - 10} y1={y + 10} x2={x + 10} y2={y + H - 10} stroke="#ef4444" strokeWidth={2} />
        </g>
      )}

      {/* Label */}
      <motion.text
        x={cx} y={cy - (sublabel ? 10 : 5)}
        textAnchor="middle"
        fontSize={15}
        fontWeight={700}
        fontFamily="monospace"
        animate={{ fill: c.label }}
        transition={{ duration: 0.3 }}
      >
        {label}
      </motion.text>

      {/* Sublabel */}
      {sublabel && (
        <motion.text
          x={cx} y={cy + (workLabel ? 4 : 10)}
          textAnchor="middle"
          fontSize={11}
          fontFamily="monospace"
          animate={{ fill: c.sub }}
          transition={{ duration: 0.3 }}
        >
          {sublabel}
        </motion.text>
      )}

      {/* Work / score label — dynamic status inside the node */}
      {workLabel && (
        <motion.text
          x={cx} y={cy + 20}
          textAnchor="middle"
          fontSize={11}
          fontWeight={600}
          fontFamily="monospace"
          initial={{ opacity: 0 }}
          animate={{ fill: c.label, opacity: 1 }}
          transition={{ duration: 0.4 }}
        >
          {workLabel}
        </motion.text>
      )}

      {/* Rep badge — sits well below the box, clear of edge labels */}
      {repLabel && (
        <motion.text
          x={cx} y={cy + H / 2 + 30}
          textAnchor="middle"
          fontSize={13}
          fontWeight={600}
          fontFamily="monospace"
          animate={{ fill: REP_COLOR[state] }}
          transition={{ duration: 0.3 }}
        >
          {repLabel}
        </motion.text>
      )}
    </motion.g>
  );
}
