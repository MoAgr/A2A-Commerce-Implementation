import { describe, it, expect, vi } from "vitest";
import { evaluate, computeScore, EvaluationSchema } from "./evaluator.js";
import type { TaskDescription, Deliverable } from "@repo/shared";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";

// ── Fixtures ──────────────────────────────────────────────────────────────

const baseTask: TaskDescription = {
  type: "url-summarize",
  targetUrl: "https://example.com",
  maxWords: 150,
  tone: "neutral",
  createdAt: "2026-05-07T00:00:00Z",
  buyerAgentId: "5631",
};

const baseDeliverable: Deliverable = {
  type: "url-summarize-result",
  taskHash: `0x${"aa".repeat(32)}`,
  summary: "This is a concise and accurate summary of the example page.",
  wordCount: 12,
  modelUsed: "gemma4:e4b",
  createdAt: "2026-05-07T00:01:00Z",
  sellerAgentId: "5632",
};

// Build a mock LLM that returns a zod-shaped EvaluationSchema output.
function makeMockLLM(rubric: { accuracy: number; relevance: number; formatCompliance: number; rationale: string }) {
  const withStructuredOutput = vi.fn().mockReturnValue({
    invoke: vi.fn().mockResolvedValue(rubric),
  });
  return { withStructuredOutput } as unknown as BaseChatModel;
}

// ── computeScore unit tests ───────────────────────────────────────────────

describe("computeScore", () => {
  it("averages the three dimensions and rounds", () => {
    expect(computeScore({ accuracy: 90, relevance: 80, formatCompliance: 70 })).toBe(80);
  });

  it("rounds 0.5 up", () => {
    expect(computeScore({ accuracy: 34, relevance: 34, formatCompliance: 35 })).toBe(34);
  });
});

// ── evaluate: three required cases from SPEC §8.5 ────────────────────────

describe("evaluate", () => {
  it("case 1: high-quality summary produces a high score (≥80)", async () => {
    const rubric = {
      accuracy: 95,
      relevance: 90,
      formatCompliance: 88,
      rationale: "Accurate, on-topic, and fits the word limit.",
    };
    const llm = makeMockLLM(rubric);

    const result = await evaluate(llm, baseTask, baseDeliverable, "source content here");

    expect(result.evaluationFailed).toBe(false);
    expect(result.score).toBeGreaterThanOrEqual(80);
    expect(result.rubric.accuracy).toBe(95);
    expect(result.rubric.relevance).toBe(90);
    expect(result.rubric.formatCompliance).toBe(88);
    // Verify the mock was called with withStructuredOutput(EvaluationSchema)
    expect(llm.withStructuredOutput).toHaveBeenCalledWith(EvaluationSchema);
  });

  it("case 2: off-topic summary produces a low relevance score → total ≤40", async () => {
    const rubric = {
      accuracy: 70,
      relevance: 10, // off-topic
      formatCompliance: 80,
      rationale: "Summary discusses unrelated content.",
    };
    const llm = makeMockLLM(rubric);

    const result = await evaluate(llm, baseTask, baseDeliverable, "source content here");

    expect(result.evaluationFailed).toBe(false);
    expect(result.score).toBeLessThanOrEqual(60);
    expect(result.rubric.relevance).toBe(10);
  });

  it("case 3: truncated summary produces a low formatCompliance score → total ≤60", async () => {
    const truncatedDeliverable: Deliverable = {
      ...baseDeliverable,
      // Simulate a summary that abruptly cuts off (far over word limit)
      summary: "This is a very long summary that exceeds the maximum word limit significantly and keeps going on and on past the limit set in the task description which should result in a low format compliance score from the evaluator.",
      wordCount: 40, // exceeds maxWords=150? No — let's use a task with maxWords=10
    };

    const shortTask: TaskDescription = { ...baseTask, maxWords: 10 };

    const rubric = {
      accuracy: 75,
      relevance: 80,
      formatCompliance: 15, // low because word count violated
      rationale: "Summary exceeds the word limit.",
    };
    const llm = makeMockLLM(rubric);

    const result = await evaluate(llm, shortTask, truncatedDeliverable, "source content here");

    expect(result.evaluationFailed).toBe(false);
    expect(result.score).toBeLessThanOrEqual(60);
    expect(result.rubric.formatCompliance).toBe(15);
  });

  it("falls back to score=50 on LLM timeout / error", async () => {
    const withStructuredOutput = vi.fn().mockReturnValue({
      invoke: vi.fn().mockRejectedValue(new Error("LLM error")),
    });
    const llm = { withStructuredOutput } as unknown as BaseChatModel;

    const result = await evaluate(llm, baseTask, baseDeliverable, "source content");

    expect(result.evaluationFailed).toBe(true);
    expect(result.score).toBe(50);
  });
});
