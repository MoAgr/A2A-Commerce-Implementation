import { z } from "zod";
import { ActionProvider, CreateAction, EvmWalletProvider, type Network } from "@coinbase/agentkit";
import { canonicalHash } from "@repo/shared";
import type { Deliverable, TaskDescription } from "@repo/shared";
import { storeContent, getContent } from "./contentStore.js";

const FetchTaskSchema = z.object({
  taskURI: z.string().url({ message: "taskURI must be a valid URL" }),
  taskHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/, "taskHash must be a 32-byte hex string"),
});

const SummarizeUrlSchema = z.object({
  targetUrl: z.string().url({ message: "targetUrl must be a valid URL" }),
  maxWords: z.number().int().positive(),
  tone: z.enum(["neutral", "executive", "technical"]),
  taskHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/, "taskHash must be a 32-byte hex string"),
  sellerAgentId: z.string().regex(/^\d+$/),
  modelUsed: z.string().default("gemma4:e4b"),
});

const StoreDeliverableSchema = z.object({
  summary: z.string().min(1),
  wordCount: z.number().int().positive(),
  taskHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  sellerAgentId: z.string().regex(/^\d+$/),
  modelUsed: z.string().default("gemma4:e4b"),
  port: z.number().int().positive(),
});

export class SummarizerActionProvider extends ActionProvider<EvmWalletProvider> {
  constructor(private readonly agentId: string, private readonly port: number) {
    super("summarizer", []);
  }

  @CreateAction({
    name: "fetch_task",
    description:
      "Fetch the task description JSON from the buyer's file server using taskURI. " +
      "Verifies the sha256 hash of the content matches taskHash. Returns the task fields.",
    schema: FetchTaskSchema,
  })
  async fetchTask(
    _walletProvider: EvmWalletProvider,
    args: z.infer<typeof FetchTaskSchema>
  ): Promise<string> {
    const response = await fetch(args.taskURI);
    if (!response.ok) {
      throw new Error(`Failed to fetch task from ${args.taskURI}: ${response.status}`);
    }
    const obj = (await response.json()) as unknown;
    const hash = await canonicalHash(obj);
    if (hash.toLowerCase() !== args.taskHash.toLowerCase()) {
      throw new Error(
        `Task hash mismatch: expected ${args.taskHash}, got ${hash}. Refusing to process.`
      );
    }
    return JSON.stringify(obj);
  }

  @CreateAction({
    name: "summarize_url",
    description:
      "Fetch the content at targetUrl and produce a URL summary using the local LLM. " +
      "The summary must be at most maxWords words and match the requested tone. " +
      "Returns { summary, wordCount }.",
    schema: SummarizeUrlSchema,
  })
  async summarizeUrl(
    _walletProvider: EvmWalletProvider,
    args: z.infer<typeof SummarizeUrlSchema>
  ): Promise<string> {
    // Fetch the target URL content
    let sourceContent = "";
    try {
      const resp = await fetch(args.targetUrl, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; SellerAgent/1.0)" },
        signal: AbortSignal.timeout(15_000),
      });
      sourceContent = await resp.text();
      // Strip HTML tags and truncate to avoid context overflow
      sourceContent = sourceContent.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (sourceContent.length > 6000) sourceContent = sourceContent.slice(0, 6000);
    } catch (e) {
      throw new Error(`Failed to fetch target URL ${args.targetUrl}: ${String(e)}`);
    }

    // Call Ollama directly to generate the summary
    const prompt = `Summarize the following web page content in at most ${args.maxWords} words using a ${args.tone} tone. Return only the summary text, nothing else.\n\n${sourceContent}`;
    const ollamaResp = await fetch("http://localhost:11434/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: args.modelUsed, prompt, stream: false }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!ollamaResp.ok) throw new Error(`Ollama error: ${ollamaResp.status}`);
    const ollamaData = (await ollamaResp.json()) as { response?: string };
    const summary = (ollamaData.response ?? "").trim();
    const wordCount = summary.split(/\s+/).filter(Boolean).length;

    return JSON.stringify({ summary, wordCount });
  }

  @CreateAction({
    name: "store_deliverable",
    description:
      "Publish a completed deliverable JSON to this seller's content store. " +
      "Returns { deliverableURI, deliverableHash } for use with deliver_task.",
    schema: StoreDeliverableSchema,
  })
  async storeDeliverable(
    _walletProvider: EvmWalletProvider,
    args: z.infer<typeof StoreDeliverableSchema>
  ): Promise<string> {
    const deliverable: Deliverable = {
      type: "url-summarize-result",
      taskHash: args.taskHash as `0x${string}`,
      summary: args.summary,
      wordCount: args.wordCount,
      modelUsed: args.modelUsed,
      createdAt: new Date().toISOString(),
      sellerAgentId: args.sellerAgentId,
    };

    const hash = await storeContent(deliverable);
    const deliverableURI = `http://localhost:${args.port}/content/${hash.slice(2)}`;

    return JSON.stringify({
      deliverableURI,
      deliverableHash: hash,
    });
  }

  @CreateAction({
    name: "get_stored_content",
    description: "Retrieve previously stored content by its sha256 hash (without 0x prefix).",
    schema: z.object({ sha256: z.string().min(64).max(66) }),
  })
  async getStoredContent(
    _walletProvider: EvmWalletProvider,
    args: { sha256: string }
  ): Promise<string> {
    const content = getContent(args.sha256);
    if (content === null) throw new Error(`Content not found for hash ${args.sha256}`);
    return content;
  }

  supportsNetwork = (network: Network): boolean => network !== null;
}

export function summarizerActionProvider(
  agentId: string,
  port: number
): SummarizerActionProvider {
  return new SummarizerActionProvider(agentId, port);
}

/** Standalone helper used in the event watcher to build a TaskDescription. */
export async function buildTaskDescription(
  task: TaskDescription,
  port: number
): Promise<{ taskURI: string; taskHash: `0x${string}` }> {
  const hash = await storeContent(task);
  const taskURI = `http://localhost:${port}/content/${hash.slice(2)}`;
  return { taskURI, taskHash: hash };
}
