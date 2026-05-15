"use client";

import { motion } from "framer-motion";

interface Props {
  pathD: string;
  onComplete?: () => void;
}

export default function X402Token({ pathD, onComplete }: Props) {
  return (
    <motion.g
      style={{ offsetPath: `path("${pathD}")`, offsetDistance: "0%", offsetRotate: "0deg" } as React.CSSProperties}
      animate={{ offsetDistance: "100%" } as Record<string, string>}
      transition={{ duration: 4.5, ease: "easeInOut" }}
      onAnimationComplete={onComplete}
    >
      {/* Orange pill badge */}
      <rect x={-80} y={-14} width={160} height={28} rx={14} fill="#1c0a00" stroke="#f97316" strokeWidth={1.5} />
      <text
        x={0} y={5}
        textAnchor="middle"
        fontSize={12}
        fontWeight={700}
        fontFamily="monospace"
        fill="#fb923c"
      >
        402 payment required
      </text>
    </motion.g>
  );
}
