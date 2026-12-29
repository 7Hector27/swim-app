// Pure helpers for the coach reschedule page. No directive, so both the
// server page and the client component can import them.

import type { LessonDurationMinutes } from "@swim-app/shared";

import {
  formatDateShort,
  formatLessonTime,
  formatWeekdayShort,
  laDateOfIso,
} from "@/components/CoachTimePicker/helpers";
import { formatDollars } from "@/lib/formatDollars";

interface RepriceArgs {
  // What the family has paid for this lesson. Null when it was free.
  chargeAmountCents: number | null | undefined;
  currentMinutes: LessonDurationMinutes;
  newMinutes: LessonDurationMinutes;
}

// "Tue, Dec 29 at 4:00 PM"
export function formatDateAtTime(isoUtc: string): string {
  return `${formatDateShort(laDateOfIso(isoUtc))} at ${formatLessonTime(isoUtc)}`;
}

// "Timmy", "Timmy and Ana", "Timmy, Ana, and Leo"
export function joinNames(names: readonly string[]): string {
  return new Intl.ListFormat("en-US", { type: "conjunction" }).format(names);
}

export function moveButtonLabel(startsAt: string | null): string {
  if (startsAt === null) return "Pick a new time";
  return `Move to ${formatWeekdayShort(laDateOfIso(startsAt))} ${formatLessonTime(startsAt)}`;
}

// Same math as the server (ADR 043): a new length scales the amount already
// charged, never today's rate card. Pool and time changes cost nothing, and
// free lessons stay free.
export function priceChangeCents({
  chargeAmountCents,
  currentMinutes,
  newMinutes,
}: RepriceArgs): number {
  if (typeof chargeAmountCents !== "number") return 0;
  return Math.round((chargeAmountCents * newMinutes) / currentMinutes) - chargeAmountCents;
}

export function priceChangeLabel(changeCents: number): string {
  if (changeCents === 0) return "No change";
  return `${formatDollars(Math.abs(changeCents))} ${changeCents > 0 ? "more" : "less"}`;
}

// Error codes that mean the picked time can't be used, so the page drops the
// pick and reloads open times.
export function isTimeRejected(code: string | undefined): boolean {
  return (
    code === "slot_unavailable" ||
    code === "not_a_lesson_day" ||
    code === "pool_closed" ||
    code === "start_in_past" ||
    code === "occupied"
  );
}

// The shared messages are written for parents. These read wrong to the
// coach.
export function moveErrorCopy(args: {
  code: string | undefined;
  message: string;
  isCustom: boolean;
}): string {
  if (args.code === "insufficient_balance") {
    return "The family's balance doesn't cover the longer lesson.";
  }
  if (args.code === "not_a_lesson_day") {
    return "You don't teach that day, so the lesson wasn't moved. Pick another day.";
  }
  if (args.code === "slot_unavailable" && args.isCustom) {
    return "You have another lesson then, so this one wasn't moved. Pick another time.";
  }
  if (args.code === "start_in_past") {
    return "That time has already passed, so the lesson wasn't moved. Pick a later time.";
  }
  return args.message;
}
