// Pure rules for the Weekly mode: where the series starts, what each week
// looks like, and what still needs the coach's choice.

import type { CoachBatchPreviewPick } from "@swim-app/shared";

import {
  formatDateLong,
  formatLessonTime,
  formatTimeOption,
  laDateOfIso,
  laDateTimeToUtcIso,
} from "@/components/CoachTimePicker/helpers";
import { addDays } from "@/lib/calendarDate";

export const WEEKLY_MAX_WEEKS = 10;
export const WEEKLY_DEFAULT_WEEKS = 8;

// ISO order, Monday = 1.
export const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export type WeekChoice = { kind: "skip" } | { kind: "move"; startsAt: string };

export interface WeekFlag {
  tag: string;
  detail: string;
  // "full" weeks get the amber tag, everything else the quiet one.
  tone: "full" | "quiet";
  // Null when no other time could work, so Skip is the only way out.
  moveLabel: "Other time" | "Other day" | null;
}

export interface PlannedWeek {
  index: number;
  // The start the weekly rule asked for.
  ruleStartsAt: string;
  // The start that will be booked. Null while flagged and when skipped.
  bookedStartsAt: string | null;
  status: "open" | "flagged" | "moved" | "skipped";
  flag: WeekFlag | null;
  priceCents: number;
  resolvedLocationId: string;
  poolMoved: boolean;
}

export function isoWeekdayOf(date: string): number {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

export function weekdayName(weekday: number): string {
  return WEEKDAY_NAMES[weekday - 1] ?? "Monday";
}

// First `weekday` on or after `anchorDate` whose lesson is still ahead.
export function firstWeeklyDate(input: {
  anchorDate: string;
  weekday: number;
  timeOfDay: string;
  nowMs: number;
}): string {
  const offset = (input.weekday - isoWeekdayOf(input.anchorDate) + 7) % 7;
  const date = addDays(input.anchorDate, offset);
  const startMs = new Date(laDateTimeToUtcIso(date, input.timeOfDay)).getTime();
  return startMs > input.nowMs ? date : addDays(date, 7);
}

function flagFor(pick: CoachBatchPreviewPick): WeekFlag {
  const time = formatLessonTime(pick.startsAt);
  switch (pick.state) {
    case "day_closed":
      return { tag: "Day off", detail: "You're off this day", tone: "quiet", moveLabel: "Other day" };
    case "pool_closed":
      return { tag: "Pool closed", detail: "The pool is closed this day", tone: "quiet", moveLabel: "Other day" };
    case "outside_hours":
      return { tag: "Outside hours", detail: `${time} is outside your hours`, tone: "quiet", moveLabel: "Other time" };
    case "blocked_time":
      return { tag: "Blocked", detail: `${time} is in a blocked time`, tone: "quiet", moveLabel: "Other time" };
    case "not_open_yet":
      return { tag: "Not open yet", detail: "Past your booking window", tone: "quiet", moveLabel: null };
    case "past":
    case "too_soon":
      return { tag: "Past", detail: `${time} has already passed`, tone: "quiet", moveLabel: "Other time" };
    default:
      return { tag: "Full", detail: fullDetail(pick.reason, time), tone: "full", moveLabel: "Other time" };
  }
}

function fullDetail(reason: string | undefined, time: string): string {
  if (reason === "travel_buffer_violated") return `Not enough drive time around ${time}`;
  if (reason === "daily_cap_exceeded") return "Your daily lesson limit is reached";
  return `${time} is booked`;
}

// Short reason under a Several dates pick that can't be booked as is.
export function pickProblem(pick: CoachBatchPreviewPick): string | null {
  if (pick.state === "available") return null;
  if (pick.state === "conflicts_batch") return "Overlaps another date in this list";
  return flagFor(pick).detail;
}

// Choices are keyed by the start the rule asked for, so a choice survives a
// change in the number of weeks and drops away when the rule itself changes.
export function planWeeks(
  picks: readonly CoachBatchPreviewPick[],
  choices: ReadonlyMap<string, WeekChoice>,
): PlannedWeek[] {
  return picks.map((pick) => {
    const base = {
      index: pick.index,
      ruleStartsAt: pick.startsAt,
      priceCents: pick.priceCents,
      resolvedLocationId: pick.resolvedLocationId,
      poolMoved: pick.poolMoved,
    };
    if (pick.state === "available") {
      return { ...base, bookedStartsAt: pick.startsAt, status: "open" as const, flag: null };
    }
    const flag = flagFor(pick);
    const choice = choices.get(pick.startsAt);
    if (choice?.kind === "skip") {
      return { ...base, bookedStartsAt: null, status: "skipped" as const, flag };
    }
    if (choice?.kind === "move") {
      // The other time came from the chosen pool's own open times, so the
      // server won't swap pools for it.
      return { ...base, bookedStartsAt: choice.startsAt, status: "moved" as const, flag, poolMoved: false };
    }
    return { ...base, bookedStartsAt: null, status: "flagged" as const, flag };
  });
}

// "Every Tuesday at 4:30 PM, Dec 29 to Feb 16"
export function weeklyRuleLine(input: {
  weekday: number;
  timeOfDay: string;
  startDate: string;
  weeks: number;
}): string {
  const monthAndDay = (date: string) => formatDateLong(date).split(", ")[1] ?? "";
  const first = monthAndDay(input.startDate);
  const last = monthAndDay(addDays(input.startDate, (input.weeks - 1) * 7));
  const range = input.weeks === 1 ? first : `${first} to ${last}`;
  return `Every ${weekdayName(input.weekday)} at ${formatTimeOption(input.timeOfDay)}, ${range}`;
}

export function isSameLaDate(firstIso: string, secondIso: string): boolean {
  return laDateOfIso(firstIso) === laDateOfIso(secondIso);
}
