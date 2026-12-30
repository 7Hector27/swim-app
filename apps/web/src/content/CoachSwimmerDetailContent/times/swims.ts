import type {
  GolfScoreCategoryTrend,
  TimesViewEventCard,
  TimesViewHistoryRow,
} from "@swim-app/shared";

export type TimedSwim = TimesViewHistoryRow & { timeHundredths: number };

// Swims that count, oldest first. The API sends history newest first.
export function timedSwims(history: TimesViewHistoryRow[]): TimedSwim[] {
  return history
    .filter((row): row is TimedSwim => !row.isDq && row.timeHundredths !== null)
    .reverse();
}

// Seconds from the first swim to the best one. Null until there is a drop.
export function droppedSinceFirst(event: TimesViewEventCard): number | null {
  const first = timedSwims(event.history)[0];
  if (first === undefined || event.bestTimeHundredths === null) return null;
  const dropped = (first.timeHundredths - event.bestTimeHundredths) / 100;
  return dropped > 0 ? dropped : null;
}

export interface GolfSwim {
  key: string;
  sessionDate: string;
  timeSeconds: number;
  strokes: number;
  score: number;
  grade: number | null;
}

// Complete golf scores in evaluation-date order, oldest first.
export function golfSwims(trend: Pick<GolfScoreCategoryTrend, "points">): GolfSwim[] {
  return trend.points
    .flatMap((point) =>
      point.timeSeconds === null || point.strokeCountValue === null
        ? []
        : [
            {
              key: `${point.sessionId}-${point.ratedAt}`,
              sessionDate: point.sessionDate,
              timeSeconds: point.timeSeconds,
              strokes: point.strokeCountValue,
              score: point.timeSeconds + point.strokeCountValue,
              grade: point.grade,
            },
          ],
    )
    .sort((swimA, swimB) => swimA.sessionDate.localeCompare(swimB.sessionDate));
}
