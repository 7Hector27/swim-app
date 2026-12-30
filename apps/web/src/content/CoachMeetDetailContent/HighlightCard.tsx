import type { ReactNode } from "react";

export interface HighlightRow {
  key: string;
  name: string;
  event: string;
  value: ReactNode;
}

interface HighlightCardProps {
  title: string;
  description: string;
  rows: HighlightRow[];
  children?: ReactNode;
}

// One card in the side panel: a swimmer and event on the left, a value on the
// right.
export default function HighlightCard({
  title,
  description,
  rows,
  children,
}: HighlightCardProps) {
  return (
    <section className="rounded-card border border-border bg-surface-raised px-5 pt-5 pb-3">
      <h2 className="text-xl text-heading">{title}</h2>
      <p className="mt-0.5 text-sm text-text-secondary">{description}</p>
      <ul className="mt-1.5 divide-y divide-border">
        {rows.map((row) => (
          <li
            key={row.key}
            className="flex items-center justify-between gap-3 py-2"
          >
            <div className="min-w-0">
              <p className="text-sm font-bold break-words text-text">
                {row.name}
              </p>
              <p className="text-xs text-text-secondary">{row.event}</p>
            </div>
            <div className="flex-none text-sm font-bold text-text">
              {row.value}
            </div>
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
}
