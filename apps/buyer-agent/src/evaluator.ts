import { z } from "zod";
import type { TaskDescription, Deliverable } from "@repo/shared";

export const EvaluationSchema = z.object({
  accuracy: z.number().min(0).max(100),
  relevance: z.number().min(0).max(100),
  formatCompliance: z.number().min(0).max(100),
  rationale: z.string().max(500),
});

export type EvaluationRubric = z.infer<typeof EvaluationSchema>;

/** Compute final score 0–100 from rubric dimensions. */
export function computeScore(rubric: Omit<EvaluationRubric, "rationale">): number {
  return Math.round((rubric.accuracy + rubric.relevance + rubric.formatCompliance) / 3);
}

const EVAL_TIMEOUT_MS = 180_000;

const FALLBACK_RUBRIC: EvaluationRubric = {
  accuracy: 50,
  relevance: 50,
  formatCompliance: 50,
  rationale: "evaluation_failed: LLM call timed out or errored.",
};

/**
 * Evaluate a seller's deliverable against the original task.
 * Calls Ollama /api/generate directly and parses JSON from the response,
 * avoiding LangChain structured output / tool calling which Gemma 4 E4B does not support.
 * Falls back to score=50 on timeout or error per SPEC §7.
 */
export async function evaluate(
  _llm: unknown,
  task: TaskDescription,
  deliverable: Deliverable,
  sourceContent: string
): Promise<{ rubric: EvaluationRubric; score: number; evaluationFailed: boolean }> {
  const prompt =
    `You are a quality evaluator for AI-generated URL summaries. ` +
    `Reply with ONLY a JSON object — no markdown, no explanation, no extra text.\n\n` +
    `ORIGINAL TASK:\n` +
    `- Target URL: ${task.targetUrl}\n` +
    `- Max words: ${task.maxWords}\n` +
    `- Tone: ${task.tone}\n\n` +
    `SOURCE CONTENT (first 3000 chars):\n${sourceContent.slice(0, 3000)}\n\n` +
    `DELIVERED SUMMARY:\n${deliverable.summary}\n\n` +
    `Word count: ${deliverable.wordCount} (limit: ${task.maxWords})\n\n` +
    `Score each dimension 0-100 and return exactly this JSON shape:\n` +
    `{"accuracy":NUMBER,"relevance":NUMBER,"formatCompliance":NUMBER,"rationale":"ONE SENTENCE"}`;

  let rubric: EvaluationRubric;
  let evaluationFailed = false;

  try {
    const ollamaResp = await fetch("http://localhost:11434/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gemma4:e4b", prompt, stream: false }),
      signal: AbortSignal.timeout(EVAL_TIMEOUT_MS),
    });
    if (!ollamaResp.ok) throw new Error(`Ollama error: ${ollamaResp.status}`);
    const ollamaData = (await ollamaResp.json()) as { response?: string };
    const raw = (ollamaData.response ?? "").trim();

    // Extract the first JSON object from the response
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) throw new Error(`No JSON found in Ollama response: ${raw.slice(0, 200)}`);
    const parsed = JSON.parse(match[0]) as Record<string, unknown>;

    rubric = EvaluationSchema.parse({
      accuracy: Number(parsed["accuracy"] ?? 50),
      relevance: Number(parsed["relevance"] ?? 50),
      formatCompliance: Number(parsed["formatCompliance"] ?? 50),
      rationale: String(parsed["rationale"] ?? ""),
    });
  } catch (e) {
    console.warn("[buyer] Evaluation failed, using fallback score=50:", String(e));
    rubric = FALLBACK_RUBRIC;
    evaluationFailed = true;
  }

  return { rubric, score: computeScore(rubric), evaluationFailed };
}
