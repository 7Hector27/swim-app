import type { TimesBoardAgingUpRow, TimesBoardNewCut } from "@swim-app/shared";

import HighlightCard from "@/components/HighlightCard";
import StatChip from "@/components/StatChip";
import { shortDateLabel } from "@/lib/meetLabels";
import { eventName } from "@/lib/swimLabels";

interface TimesSideCardsProps {
  recentNewCuts: readonly TimesBoardNewCut[];
  agingUpSoon: readonly TimesBoardAgingUpRow[];
  todayIso: string;
}

function EmptyNote({ children }: { children: string }) {
  return (
    <p className="mt-1 mb-2 rounded-xl border border-dashed border-border px-3 py-2.5 text-sm text-text-secondary">
      {children}
    </p>
  );
}

export default function TimesSideCards({
  recentNewCuts,
  agingUpSoon,
  todayIso,
}: TimesSideCardsProps) {
  return (
    <div className="flex min-w-0 flex-col gap-4 tablet:grid tablet:grid-cols-2 tablet:items-start desktop:flex desktop:items-stretch">
      <HighlightCard
        title="Recent new cuts"
        description="Newest first."
        rows={recentNewCuts.map((cut) => ({
          key: cut.swimId,
          name: `${cut.firstName} ${cut.lastName}`,
          event: `${eventName(cut)}, ${shortDateLabel(cut.swumOn, todayIso)}`,
          value: <StatChip tone="cut">New {cut.cutName}</StatChip>,
        }))}
      >
        {recentNewCuts.length === 0 && (
          <EmptyNote>No new cuts in this range.</EmptyNote>
        )}
      </HighlightCard>
      <HighlightCard
        title="Aging up soon"
        description="Their cuts get faster on their birthday."
        rows={agingUpSoon.map((row) => ({
          key: row.swimmerId,
          name: `${row.firstName} ${row.lastName}`,
          event: [
            `${row.nextAgeGroupLabel} on ${shortDateLabel(row.birthday, todayIso)}.`,
            ...(row.note === null ? [] : [`${row.note}.`]),
          ].join(" "),
          value: null,
        }))}
      >
        {agingUpSoon.length === 0 && (
          <EmptyNote>No swimmers age up in the next 60 days.</EmptyNote>
        )}
      </HighlightCard>
    </div>
  );
}
