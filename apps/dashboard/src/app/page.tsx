import Dashboard from "@/components/Dashboard";
import type { StreamedEvent } from "@/lib/events-client";

interface StateResponse {
  escrow: string;
  agents: {
    buyer: { agentId: string; wallet: string };
    sellerA: { agentId: string; wallet: string };
    sellerB: { agentId: string; wallet: string };
  };
  blockNumber: string;
  nextTradeId: string;
  reputation: {
    sellerA: { count: string; value: string; decimals: number };
    sellerB: { count: string; value: string; decimals: number };
  };
  gatingDecisions: unknown[];
  recentEvents: StreamedEvent[];
  error?: string;
}

async function getInitialState(): Promise<StateResponse> {
  try {
    const res = await fetch("http://localhost:3000/api/state", {
      cache: "no-store",
    });
    return res.json() as Promise<StateResponse>;
  } catch {
    // Return minimal fallback if the API isn't ready yet
    return {
      escrow: "0x0000000000000000000000000000000000000000",
      agents: {
        buyer:   { agentId: "?", wallet: "0x0000000000000000000000000000000000000000" },
        sellerA: { agentId: "?", wallet: "0x0000000000000000000000000000000000000000" },
        sellerB: { agentId: "?", wallet: "0x0000000000000000000000000000000000000000" },
      },
      blockNumber: "0",
      nextTradeId: "0",
      reputation: {
        sellerA: { count: "0", value: "0", decimals: 0 },
        sellerB: { count: "0", value: "0", decimals: 0 },
      },
      gatingDecisions: [],
      recentEvents: [],
    };
  }
}

export default async function Page() {
  const state = await getInitialState();

  return (
    <Dashboard
      escrow={state.escrow}
      agents={state.agents}
      nextTradeId={state.nextTradeId}
      reputation={state.reputation}
      seedEvents={state.recentEvents}
    />
  );
}
