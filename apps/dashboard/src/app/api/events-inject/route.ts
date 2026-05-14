// Dev-only endpoint: injects a synthetic StreamedEvent into the SSE broadcast.
// Used by scripts/replay-flow.ts to replay captured event logs without live chain interaction.
// Returns 403 in production.

import { NextResponse } from "next/server";
import { broadcast } from "@/lib/eventStore";
import type { StreamedEvent } from "@/lib/eventStore";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "not available in production" }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const ev = body as Partial<StreamedEvent>;
  if (!ev.type || !ev.args) {
    return NextResponse.json({ error: "missing type or args" }, { status: 400 });
  }

  const full = broadcast({
    type: ev.type,
    ts: ev.ts ?? Date.now(),
    txHash: ev.txHash,
    args: ev.args,
  });

  return NextResponse.json({ ok: true, id: full.id });
}
