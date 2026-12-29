import type { CoachBookingWarnings } from "@swim-app/shared";
import {
  computeCoachBookingWarnings,
  type ComputeCoachBookingWarningsInput,
} from "./coachBookingWarnings";

interface CheckCoachRescheduleOverrideInput extends ComputeCoachBookingWarningsInput {
  // Whether a one-off or yearly closure covers the new date at the new pool.
  isPoolClosed: boolean;
  acknowledgedWarnings: Partial<CoachBookingWarnings>;
}

export type CoachRescheduleOverrideResult =
  // `override` is the server's own warning set, or null when none fired.
  | { kind: "ok"; override: CoachBookingWarnings | null }
  | { kind: "rejected"; reason: "pool_closed" | "occupied" }
  | { kind: "warnings"; warnings: CoachBookingWarnings };

// ADR 029's custom-time rules, applied to a coach moving a lesson. A closed
// pool and an overlap with another lesson always reject. Every other limit
// is a warning the coach has to accept by name. Call it under the day lock,
// with `existingLessons` leaving out the lesson being moved.
export function checkCoachRescheduleOverride({
  isPoolClosed,
  acknowledgedWarnings,
  ...input
}: CheckCoachRescheduleOverrideInput): CoachRescheduleOverrideResult {
  if (isPoolClosed) return { kind: "rejected", reason: "pool_closed" };

  const startMs = input.startsAt.getTime();
  const endMs = startMs + input.durationMinutes * 60_000;
  const hasOverlap = input.existingLessons.some((lesson) => {
    const lessonStartMs = lesson.startsAt.getTime();
    const lessonEndMs = lessonStartMs + lesson.durationMinutes * 60_000;
    return startMs < lessonEndMs && lessonStartMs < endMs;
  });
  if (hasOverlap) return { kind: "rejected", reason: "occupied" };

  const warnings = computeCoachBookingWarnings(input);
  const activeKeys = (Object.keys(warnings) as (keyof CoachBookingWarnings)[]).filter(
    (key) => warnings[key],
  );
  if (activeKeys.some((key) => acknowledgedWarnings[key] !== true)) {
    return { kind: "warnings", warnings };
  }
  return { kind: "ok", override: activeKeys.length > 0 ? warnings : null };
}
