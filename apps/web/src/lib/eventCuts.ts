import type {
  TimesViewCutLine,
  TimesViewEventCard,
  TimesViewSetSummary,
} from "@swim-app/shared";

export interface EventCuts {
  set: TimesViewSetSummary;
  // The fastest cut already made, and the one after it.
  current: TimesViewCutLine | null;
  next: TimesViewCutLine | null;
  secondsToNext: number | null;
}

export function cutProgress(
  bestHundredths: number,
  ladder: TimesViewCutLine[],
): Omit<EventCuts, "set"> {
  const reached = ladder.filter((cut) => bestHundredths <= cut.cutHundredths);
  const next = ladder.find((cut) => bestHundredths > cut.cutHundredths) ?? null;
  return {
    current: reached[reached.length - 1] ?? null,
    next,
    secondsToNext: next === null ? null : (bestHundredths - next.cutHundredths) / 100,
  };
}

// The cuts an event is measured against. Level sets (USA Swimming) come first;
// a league's qualifying time fills in where they have no cut for the event.
export function eventCuts(
  event: TimesViewEventCard,
  sets: TimesViewSetSummary[],
): EventCuts | null {
  if (event.bestTimeHundredths === null) return null;
  const chips = event.perSet.filter((chip) => chip.ladder.length > 0);
  const chip = chips.find((entry) => entry.setKind === "levels") ?? chips[0];
  const set = sets.find((entry) => entry.id === chip?.setId);
  if (chip === undefined || set === undefined) return null;
  return { set, ...cutProgress(event.bestTimeHundredths, chip.ladder) };
}

export function formatSecondsToGo(seconds: number): string {
  return `${seconds.toFixed(2)}s`;
}

// "BB · 0.45s to A"
export function cutTagLabel(cuts: EventCuts): string {
  const toGo =
    cuts.next !== null && cuts.secondsToNext !== null
      ? `${formatSecondsToGo(cuts.secondsToNext)} to ${cuts.next.levelName}`
      : null;
  return [cuts.current?.levelName, toGo].filter(Boolean).join(" · ");
}
