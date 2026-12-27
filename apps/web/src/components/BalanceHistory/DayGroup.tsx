import type { BalanceHistoryEntry } from "@swim-app/shared";

import HistoryRow from "./HistoryRow";

interface Props {
  heading: string;
  entries: readonly BalanceHistoryEntry[];
  headingId: string;
}

export default function DayGroup({ heading, entries, headingId }: Props) {
  return (
    <section aria-labelledby={headingId}>
      {/* Figtree, not Fraunces: day headers read as a small label row
          rather than a section headline. The global h2 rule in
          globals.css sets font-heading (Fraunces) + weight 600, which
          this `font-body font-extrabold` combo overrides. */}
      <h2
        id={headingId}
        className="m-0 mb-2 font-body font-extrabold text-[13px] tracking-[0.06em] uppercase text-text-secondary"
      >
        {heading}
      </h2>
      <ul className="list-none m-0 p-0 bg-surface-raised border border-border rounded-card overflow-hidden divide-y divide-border">
        {entries.map((entry) => (
          <HistoryRow key={entry.id} entry={entry} />
        ))}
      </ul>
    </section>
  );
}
