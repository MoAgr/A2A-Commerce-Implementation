import { NextRequest, NextResponse } from "next/server";
import { addGatingDecision } from "@/lib/eventStore";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      sellerAgentId: string;
      observedRateBps: number;
      observedCount: number;
      thresholdBps: number;
      passed: boolean;
      reason: string;
    };

    addGatingDecision({
      sellerAgentId: body.sellerAgentId,
      observedRateBps: body.observedRateBps,
      observedCount: body.observedCount,
      thresholdBps: body.thresholdBps,
      passed: body.passed,
      reason: body.reason,
      ts: Date.now(),
    });

    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 400 });
  }
}
