import { getSafeDemoState } from "@/lib/demoState";
import { publicClient } from "@/lib/publicClient";
import { escrowAbi } from "@/lib/abis";
import { newFeedbackEventAbi } from "@/lib/abis";
import { REPUTATION_REGISTRY } from "@repo/shared";
import { addClient, broadcast, getRecentEvents } from "@/lib/eventStore";
import type { StreamedEvent } from "@/lib/eventStore";

export const dynamic = "force-dynamic";

// Start chain watchers once per server lifetime (guarded by globalThis flag)
const g = globalThis as typeof globalThis & { __watchersStarted?: boolean };

function startWatchers(escrowAddress: `0x${string}`) {
  if (g.__watchersStarted) return;
  g.__watchersStarted = true;

  // ── Escrow events ──────────────────────────────────────────────────────────

  const escrowEvents = [
    "TradeCreated",
    "TradeFunded",
    "TaskAcknowledged",
    "TaskDelivered",
    "TradeSettled",
    "TradeReclaimed",
    "TradeCancelled",
  ] as const;

  for (const eventName of escrowEvents) {
    publicClient.watchContractEvent({
      address: escrowAddress,
      abi: escrowAbi,
      eventName,
      onLogs: (logs) => {
        for (const log of logs) {
          const args: Record<string, unknown> = {};
          if (log.args) {
            for (const [k, v] of Object.entries(log.args as Record<string, unknown>)) {
              args[k] = typeof v === "bigint" ? v.toString() : v;
            }
          }
          broadcast({
            type: eventName,
            ts: Date.now(),
            blockNumber: log.blockNumber ?? undefined,
            txHash: log.transactionHash ?? undefined,
            args,
          });
        }
      },
      onError: (e) => console.error(`[dashboard] escrow ${eventName} watch error:`, e),
    });
  }

  // ── Reputation registry: NewFeedback ──────────────────────────────────────

  publicClient.watchContractEvent({
    address: REPUTATION_REGISTRY,
    abi: newFeedbackEventAbi,
    eventName: "NewFeedback",
    onLogs: (logs) => {
      for (const log of logs) {
        const a = log.args as Record<string, unknown>;
        const args: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(a)) {
          args[k] = typeof v === "bigint" ? v.toString() : v;
        }
        broadcast({
          type: "NewFeedback",
          ts: Date.now(),
          blockNumber: log.blockNumber ?? undefined,
          txHash: log.transactionHash ?? undefined,
          args,
        });
      }
    },
    onError: (e) => console.error("[dashboard] NewFeedback watch error:", e),
  });
}

function encodeSSE(event: StreamedEvent): string {
  const data = JSON.stringify(event, (_, v) =>
    typeof v === "bigint" ? v.toString() : v
  );
  return `id:${event.id}\ndata:${data}\n\n`;
}

export async function GET(): Promise<Response> {
  const state = getSafeDemoState();
  startWatchers(state.escrow);

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream({
    start(controller) {
      // Send recent history so the browser catches up on connect
      for (const ev of getRecentEvents(50)) {
        controller.enqueue(encoder.encode(encodeSSE(ev)));
      }

      // Register for new events
      const send = (ev: StreamedEvent) => {
        try {
          controller.enqueue(encoder.encode(encodeSSE(ev)));
        } catch {
          // client disconnected
        }
      };

      cleanup = addClient(send);

      // Heartbeat every 15s to keep the connection alive
      const heartbeat = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": heartbeat\n\n"));
        } catch {
          clearInterval(heartbeat);
        }
      }, 15_000);
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
