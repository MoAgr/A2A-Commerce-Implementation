// TODO: evaluator with structured output schema
import { z } from "zod";

export const EvaluationSchema = z.object({
  starred: z.number().min(0).max(5),
  successRate: z.number().min(0).max(100),
  responseTime: z.number().min(0).max(100),
  accept: z.boolean(),
});

export type Evaluation = z.infer<typeof EvaluationSchema>;

export async function evaluate(content: string): Promise<Evaluation> {
  // TODO: call Ollama with structured output
  throw new Error("not implemented");
}
