import { useState } from "react";
import type { MeetResultSwimmerCard } from "@swim-app/shared";

import HighlightCard from "@/components/HighlightCard";
import StatChip from "@/components/StatChip";
import { eventName } from "@/lib/swimLabels";

interface NewCutsCardProps {
  cards: MeetResultSwimmerCard[];
}

const FIRST_SHOWN = 5;

export default function NewCutsCard({ cards }: NewCutsCardProps) {
  const [showAll, setShowAll] = useState(false);

  const rows = cards.flatMap((card) =>
    card.events
      .filter((event) => event.isNewCut)
      .map((event) => ({
        key: event.swimId,
        name: `${card.firstName} ${card.lastName}`,
        event: eventName(event),
        value: <StatChip tone="cut">New {event.cutName} cut</StatChip>,
      })),
  );
  if (rows.length === 0) return null;

  return (
    <HighlightCard
      title="New cuts"
      description="Reached for the first time at this meet."
      rows={showAll ? rows : rows.slice(0, FIRST_SHOWN)}
    >
      {!showAll && rows.length > FIRST_SHOWN && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="min-h-11 text-sm font-bold text-link"
        >
          Show all {rows.length}
        </button>
      )}
    </HighlightCard>
  );
}
