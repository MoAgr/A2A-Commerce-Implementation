interface Props {
  state: string | null;
}

const STATE_STYLES: Record<string, string> = {
  Idle:        "bg-neutral-800 text-neutral-400",
  Offline:     "bg-neutral-800 text-neutral-500",
  Created:     "bg-blue-950 text-blue-300",
  Funded:      "bg-blue-900 text-blue-200",
  TaskOngoing: "bg-amber-950 text-amber-300",
  Delivered:   "bg-orange-950 text-orange-300",
  Settled:     "bg-green-950 text-green-300",
  Cancelled:   "bg-red-950 text-red-400",
  Expired:     "bg-red-950 text-red-400",
};

export default function StateBadge({ state }: Props) {
  const label = state ?? "Idle";
  const cls = STATE_STYLES[label] ?? "bg-neutral-800 text-neutral-400";
  return (
    <span className={`inline-block px-2 py-0.5 rounded text-xs font-mono font-medium tracking-wide ${cls}`}>
      {label}
    </span>
  );
}
