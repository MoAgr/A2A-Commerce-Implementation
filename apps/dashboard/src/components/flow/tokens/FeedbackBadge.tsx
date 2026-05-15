"use client";

import { motion } from "framer-motion";
import type { TokenKind } from "@/lib/flow-choreography";

interface Props {
  pathD: string;
  kind: TokenKind;
  label: string;
  onComplete?: () => void;
}

const KIND_STYLE: Partial<Record<TokenKind, { stroke: string; bg: string; text: string }>> = {
  "feedback-starred":      { stroke: "#eab308", bg: "#1a1500", text: "#fde047" },
  "feedback-successRate":  { stroke: "#22c55e", bg: "#052e16", text: "#86efac" },
  "feedback-responseTime": { stroke: "#3b82f6", bg: "#0c1a2e", text: "#93c5fd" },
};

export default function FeedbackBadge({ pathD, kind, label, onComplete }: Props) {
  const style = KIND_STYLE[kind] ?? { stroke: "#6b7280", bg: "#111", text: "#9ca3af" };
  const textW = Math.max(label.length * 6.5 + 20, 80);

  return (
    <motion.g
      style={{ offsetPath: `path("${pathD}")`, offsetDistance: "0%", offsetRotate: "0deg" } as React.CSSProperties}
      animate={{ offsetDistance: "100%" } as Record<string, string>}
      transition={{ duration: 2.5, ease: "easeInOut" }}
      onAnimationComplete={onComplete}
    >
      <rect
        x={-textW / 2} y={-13}
        width={textW} height={26}
        rx={13}
        fill={style.bg}
        stroke={style.stroke}
        strokeWidth={1.5}
      />
      <text
        x={0} y={5}
        textAnchor="middle"
        fontSize={11}
        fontWeight={600}
        fontFamily="monospace"
        fill={style.text}
      >
        {label}
      </text>
    </motion.g>
  );
}
