export interface TaskDescription {
  type: "url-summarize";
  targetUrl: string;
  maxWords: number;
  tone: "neutral" | "executive" | "technical";
  createdAt: string;
  buyerAgentId: string;
}

export interface Deliverable {
  type: "url-summarize-result";
  taskHash: `0x${string}`;
  summary: string;
  wordCount: number;
  modelUsed: string;
  createdAt: string;
  sellerAgentId: string;
}

export interface EvaluationResult {
  score: number;
  responseTimeMs: number;
  rubric: {
    accuracy: number;
    relevance: number;
    formatCompliance: number;
  };
  rationale: string;
}

// Mirrors the getTrade() ABI output struct from ReputationGatedEscrow.
export interface Trade {
  buyerAgentId: bigint;
  sellerAgentId: bigint;
  buyerWallet: `0x${string}`;
  createdAt: bigint;
  gatingObservedRate: number;
  sellerWallet: `0x${string}`;
  fundedAt: bigint;
  state: number;
  noFeedbackOptIn: boolean;
  amount: bigint;
  taskHash: `0x${string}`;
  deliverableHash: `0x${string}`;
  acknowledgedAt: bigint;
  deliveredAt: bigint;
  gatingObservedCount: number;
  gatingThresholdRate: number;
  finalScore: number;
  responseTimeMs: number;
}

interface AgentEntry {
  agentId: string;
  wallet: string;
  privateKey: string;
}

interface ReviewerEntry {
  address: string;
  privateKey: string;
}

// Shape of .demo-state.json written by the seed script.
// This type lives here for documentation purposes only — packages never read
// .demo-state.json directly. Consumers load and pass values explicitly.
export interface DemoState {
  deployedAt: string;
  escrow: string;
  agents: {
    buyer: AgentEntry;
    sellerA: AgentEntry;
    sellerB: AgentEntry;
  };
  trustedReviewers: ReviewerEntry[];
}
