import type {
  MeetResultEventRow,
  MeetResultSwimmerCard,
} from "@swim-app/shared";

import type { StatChipTone } from "@/components/StatChip/StatChip";
import { formatGap } from "@/lib/swimLabels";

export type ResultFilter = "all" | "pbs" | "new_cuts" | "dq";

// The swimmers with at least one swim of that kind, narrowed to a name search.
export function filterCards(
  cards: readonly MeetResultSwimmerCard[],
  filter: ResultFilter,
  query: string,
): MeetResultSwimmerCard[] {
  const words = query.trim().toLowerCase();
  const hasAny: Record<ResultFilter, (card: MeetResultSwimmerCard) => boolean> =
    {
      all: () => true,
      pbs: (card) => card.pbCount > 0,
      new_cuts: (card) => card.newCutCount > 0,
      dq: (card) => card.dqCount > 0,
    };
  return cards.filter(
    (card) =>
      hasAny[filter](card) &&
      `${card.firstName} ${card.lastName}`.toLowerCase().includes(words),
  );
}

export interface Comparison {
  // Null reads as plain text instead of a chip.
  tone: StatChipTone | null;
  label: string;
}

// The swim against the swimmer's best before this meet.
export function comparisonLabel(
  event: Pick<
    MeetResultEventRow,
    "isDq" | "timeHundredths" | "pbBeforeTimeHundredths" | "isFirstSwim"
  >,
): Comparison {
  if (event.isDq || event.timeHundredths === null) {
    return { tone: "dq", label: "DQ" };
  }
  if (event.isFirstSwim || event.pbBeforeTimeHundredths === null) {
    return { tone: "neutral", label: "First swim" };
  }
  const gap = event.timeHundredths - event.pbBeforeTimeHundredths;
  if (gap < 0) return { tone: "pb", label: `PB, ${formatGap(-gap)} faster` };
  if (gap === 0) return { tone: null, label: "Matched best" };
  return { tone: null, label: `${formatGap(gap)} slower` };
}

// "0.33 to AA"
export function toCutLabel(secondsAway: number, cutName: string): string {
  return `${formatGap(Math.round(secondsAway * 100))} to ${cutName}`;
}
