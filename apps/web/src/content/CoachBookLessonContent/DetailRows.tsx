import type { ReactNode } from "react";

export interface DetailRow {
  label: string;
  value: ReactNode;
}

// Label on the left, value on the right, one line each.
export default function DetailRows({ rows }: { rows: DetailRow[] }) {
  return (
    <dl className="divide-y divide-card-raised-border">
      {rows.map((row) => (
        <div key={row.label} className="flex items-baseline justify-between gap-4 py-3">
          <dt className="flex-none text-sm text-text-secondary">{row.label}</dt>
          <dd className="text-right text-sm font-bold tabular-nums text-heading">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
