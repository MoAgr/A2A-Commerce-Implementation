"use client";

import { motion } from "framer-motion";

interface Props {
  id: string;
  d: string;
  dashed?: boolean;
  color?: string;
  drawIn?: boolean;
}

export default function FlowEdge({
  id,
  d,
  dashed = false,
  color = "#404040",
  drawIn = false,
}: Props) {
  if (dashed) {
    // Probe edge: pulse from invisible → bright → dim → gone over ~1.1s
    return (
      <motion.path
        key={id}
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeDasharray="8 5"
        markerEnd="url(#arrowMuted)"
        initial={{ opacity: 0, pathLength: 0 }}
        animate={{ opacity: [0, 1, 1, 0], pathLength: [0, 1, 1, 1] }}
        transition={{ duration: 1.1, times: [0, 0.2, 0.7, 1], ease: "easeInOut" }}
      />
    );
  }

  return (
    <motion.path
      key={id}
      d={d}
      fill="none"
      stroke={color}
      strokeWidth={1.5}
      markerEnd="url(#arrowMuted)"
      initial={drawIn ? { pathLength: 0, opacity: 0 } : { pathLength: 1, opacity: 1 }}
      animate={{ pathLength: 1, opacity: 1 }}
      transition={{ duration: drawIn ? 0.7 : 0, ease: "easeInOut" }}
    />
  );
}
