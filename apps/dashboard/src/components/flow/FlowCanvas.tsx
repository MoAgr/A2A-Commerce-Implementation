"use client";
// TODO: FlowCanvas -- will use React Flow
import React from "react";

export default function FlowCanvas() {
  // TODO: wire nodes, edges, token animations
  return <div className="w-full h-full bg-gray-900" />;
}


// fix: switched to zustand store for flow state -- React Flow was not re-rendering
// on external event updates because ReactFlow internal state was stale
