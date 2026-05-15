"use client";

import { motion } from "framer-motion";

interface Props {
  pathD: string;
  onComplete?: () => void;
}

export default function DeliverableToken({ pathD, onComplete }: Props) {
  return (
    <motion.g
      style={{ offsetPath: `path("${pathD}")`, offsetDistance: "0%", offsetRotate: "0deg" } as React.CSSProperties}
      animate={{ offsetDistance: "100%" } as Record<string, string>}
      transition={{ duration: 2.5, ease: "easeInOut" }}
      onAnimationComplete={onComplete}
    >
      {/* Document icon */}
      <rect x={-14} y={-18} width={28} height={36} rx={3} fill="#1f2937" stroke="#6b7280" strokeWidth={1.5} />
      {/* Folded corner */}
      <polyline points="-14,-18 -14,-10 -6,-18" fill="#374151" stroke="#6b7280" strokeWidth={1} />
      {/* Lines */}
      <line x1={-8} y1={-4} x2={10} y2={-4} stroke="#9ca3af" strokeWidth={1.5} />
      <line x1={-8} y1={3}  x2={10} y2={3}  stroke="#9ca3af" strokeWidth={1.5} />
      <line x1={-8} y1={10} x2={6}  y2={10} stroke="#9ca3af" strokeWidth={1.5} />
      {/* Label */}
      <text
        x={0} y={28}
        textAnchor="middle"
        fontSize={10}
        fontWeight={600}
        fontFamily="monospace"
        fill="#9ca3af"
      >
        deliverable
      </text>
    </motion.g>
  );
}
