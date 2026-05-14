import type { TradeTimeline } from "@/lib/events-client";

interface Props {
  timeline: TradeTimeline;
}

const STEPS = ["Created", "Funded", "TaskOngoing", "Delivered", "Settled"] as const;
type Step = typeof STEPS[number];

const STEP_LABEL: Record<Step, string> = {
  Created:     "Created",
  Funded:      "Funded",
  TaskOngoing: "Ongoing",
  Delivered:   "Delivered",
  Settled:     "Settled",
};

function elapsed(from: number, to: number): string {
  const s = Math.round((to - from) / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

export default function TradeProgress({ timeline }: Props) {
  const stepMap = new Map(timeline.steps.map((s) => [s.state, s]));
  const completedIdx = STEPS.reduce((acc, step, i) => stepMap.has(step) ? i : acc, -1);

  return (
    <div className="border-t border-neutral-800 pt-3">
      <div className="text-xs text-neutral-500 mb-2">Trade lifecycle · #{timeline.tradeId}</div>
      <div className="flex items-start gap-0">
        {STEPS.map((step, i) => {
          const done = stepMap.has(step);
          const active = i === completedIdx;
          const stepData = stepMap.get(step);
          const prevStep = i > 0 ? stepMap.get(STEPS[i - 1]) : null;
          const elapsedLabel = done && prevStep ? elapsed(prevStep.ts, stepData!.ts) : null;

          return (
            <div key={step} className="flex items-start flex-1 min-w-0">
              {/* Connector line before (except first) */}
              {i > 0 && (
                <div className={`h-px w-full mt-[5px] shrink ${done ? "bg-neutral-500" : "bg-neutral-800"}`} />
              )}
              <div className="flex flex-col items-center shrink-0">
                {/* Node */}
                <div className={`w-2.5 h-2.5 rounded-full border ${
                  active
                    ? "bg-blue-400 border-blue-400"
                    : done
                      ? "bg-neutral-500 border-neutral-500"
                      : "bg-transparent border-neutral-700"
                }`} />
                {/* Label */}
                <div className={`text-[9px] mt-1 text-center whitespace-nowrap font-mono ${
                  active ? "text-blue-400" : done ? "text-neutral-500" : "text-neutral-700"
                }`}>
                  {STEP_LABEL[step]}
                </div>
                {/* Elapsed */}
                {elapsedLabel && (
                  <div className="text-[8px] text-neutral-600 mt-0.5 text-center whitespace-nowrap">
                    +{elapsedLabel}
                  </div>
                )}
              </div>
              {/* Connector line after (except last) */}
              {i < STEPS.length - 1 && (
                <div className={`h-px w-full mt-[5px] shrink ${stepMap.has(STEPS[i + 1]) ? "bg-neutral-500" : "bg-neutral-800"}`} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
