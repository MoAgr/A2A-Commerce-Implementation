"use client";

import { motion } from "framer-motion";

interface Props {
  pathD: string;
  label: string;
  onComplete?: () => void;
}

export default function UsdcToken({ pathD, label, onComplete }: Props) {
  return (
    <motion.g
      style={{ offsetPath: `path("${pathD}")`, offsetDistance: "0%", offsetRotate: "0deg" } as React.CSSProperties}
      animate={{ offsetDistance: "100%" } as Record<string, string>}
      transition={{ duration: 2.5, ease: "easeInOut" }}
      onAnimationComplete={onComplete}
    >
      {/* USDC blue circle */}
      <circle cx={0} cy={0} r={16} fill="#1a3a5c" stroke="#2775CA" strokeWidth={2} />
      <text
        x={0} y={5}
        textAnchor="middle"
        fontSize={13}
        fontWeight={800}
        fontFamily="monospace"
        fill="#2775CA"
      >
        $
      </text>
      {/* Label on a pill below */}
      <rect x={-36} y={20} width={72} height={18} rx={9} fill="#0c1a2e" stroke="#2775CA" strokeWidth={1} />
      <text
        x={0} y={33}
        textAnchor="middle"
        fontSize={10}
        fontWeight={600}
        fontFamily="monospace"
        fill="#60a5fa"
      >
        {label}
      </text>
    </motion.g>
  );
}
