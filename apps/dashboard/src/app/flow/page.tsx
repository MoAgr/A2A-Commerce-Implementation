import FlowCanvas from "@/components/flow/FlowCanvas";
import type { StreamedEvent } from "@/lib/events-client";

interface StateResponse {
  escrow: string;
  agents: {
    buyer:   { agentId: string; wallet: string };
    sellerA: { agentId: string; wallet: string };
    sellerB: { agentId: string; wallet: string };
  };
  recentEvents: StreamedEvent[];
  error?: string;
}

async function getInitialState(): Promise<StateResponse> {
  try {
    const res = await fetch("http://localhost:3000/api/state", { cache: "no-store" });
    return res.json() as Promise<StateResponse>;
  } catch {
    return {
      escrow: "0x0000000000000000000000000000000000000000",
      agents: {
        buyer:   { agentId: "?", wallet: "0x0000000000000000000000000000000000000000" },
        sellerA: { agentId: "?", wallet: "0x0000000000000000000000000000000000000000" },
        sellerB: { agentId: "?", wallet: "0x0000000000000000000000000000000000000000" },
      },
      recentEvents: [],
    };
  }
}

export default async function FlowPage() {
  const state = await getInitialState();

  return (
    <FlowCanvas
      escrow={state.escrow}
      agents={state.agents}
      seedEvents={state.recentEvents}
    />
  );
}
