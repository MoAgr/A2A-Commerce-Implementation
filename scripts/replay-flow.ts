/**
 * replay-flow.ts
 *
 * Replays a captured SSE event log against /api/events-inject so that
 * the /flow viz animates identically to a live run, without spending gas.
 *
 * Usage:
 *   pnpm tsx scripts/replay-flow.ts <path-to-events.json> [--fast] [--delay <ms>]
 *
 * Options:
 *   --fast           400ms between events (default: 2000ms)
 *   --delay <ms>     Custom inter-event delay in milliseconds
 *
 * Event log format: JSON array of StreamedEvent objects captured from /api/events.
 * To capture a live run:
 *   curl -N http://localhost:3000/api/events | tee /tmp/events.ndjson
 *   # then convert to JSON array: jq -s '.' /tmp/events.ndjson > captured-events.json
 *   # (each line from the SSE stream is: "data: {...}\n\n")
 *
 * Alternatively use scripts/capture-flow.ts (future) or manually build an event array.
 *
 * Requires: dashboard dev server running at http://localhost:3000
 */

import { readFileSync } from "fs";
import { resolve } from "path";

interface StreamedEvent {
  id?: string;
  type: string;
  ts?: number;
  txHash?: string;
  args: Record<string, unknown>;
}

// ─── Parse args ───────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
if (args.length === 0 || args[0]?.startsWith("--")) {
  console.error("Usage: pnpm tsx scripts/replay-flow.ts <events.json> [--fast] [--delay <ms>]");
  process.exit(1);
}

const filePath = resolve(args[0]!);
let delay = 2000;

for (let i = 1; i < args.length; i++) {
  if (args[i] === "--fast") delay = 400;
  if (args[i] === "--delay" && args[i + 1]) {
    delay = parseInt(args[i + 1]!, 10);
    i++;
  }
}

// ─── Load events ──────────────────────────────────────────────────────────────

let events: StreamedEvent[];
try {
  const raw = readFileSync(filePath, "utf-8");

  // Support both JSON array and newline-delimited SSE format ("data: {...}")
  if (raw.trimStart().startsWith("[")) {
    events = JSON.parse(raw) as StreamedEvent[];
  } else {
    // NDJSON / SSE stream format
    events = raw
      .split("\n")
      .filter((line) => line.startsWith("data: "))
      .map((line) => JSON.parse(line.slice(6).trim()) as StreamedEvent);
  }
} catch (err) {
  console.error(`Failed to read event log: ${String(err)}`);
  process.exit(1);
}

console.log(`Loaded ${events.length} events from ${filePath}`);
console.log(`Inter-event delay: ${delay}ms`);
console.log(`Dashboard: http://localhost:3000/flow`);
console.log("─".repeat(50));

// ─── Inject events ────────────────────────────────────────────────────────────

async function injectEvent(ev: StreamedEvent): Promise<void> {
  const body = {
    type: ev.type,
    ts: Date.now(),
    txHash: ev.txHash,
    args: ev.args,
  };

  const res = await fetch("http://localhost:3000/api/events-inject", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Inject failed (${res.status}): ${text}`);
  }

  const json = (await res.json()) as { ok: boolean; id: string };
  console.log(`  [${json.id}] ${ev.type}`);
}

async function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function run(): Promise<void> {
  console.log("Starting replay…\n");

  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;

    try {
      await injectEvent(ev);
    } catch (err) {
      console.error(`Error injecting event ${i} (${ev.type}): ${String(err)}`);
      console.error("Is the dashboard running at http://localhost:3000?");
      process.exit(1);
    }

    if (i < events.length - 1) {
      process.stdout.write(`  waiting ${delay}ms…\r`);
      await sleep(delay);
    }
  }

  console.log("\nReplay complete.");
}

run().catch((err: unknown) => {
  console.error(String(err));
  process.exit(1);
});
