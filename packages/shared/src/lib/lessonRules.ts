import type { LessonDurationMinutes } from "../schemas/booking";
import { ageOnDate } from "./cuts";

// Parent-only, like LENGTHS_ALLOWED_BY_GROUP (ADR 043). Swimmers this age or
// younger take 30-minute lessons. Coach bookings ignore it.
export const SHORT_LESSON_MAX_AGE = 3;
export const SHORT_LESSON_MINUTES: LessonDurationMinutes = 30;

// Age is taken on the day of the lesson, so a swimmer who turns 4 before the
// lesson can book any length for it.
export function needsShortLesson(birthDate: string, lessonDate: string): boolean {
  return ageOnDate(birthDate, lessonDate) <= SHORT_LESSON_MAX_AGE;
}

export function isLengthAllowedForAges(
  durationMinutes: LessonDurationMinutes,
  birthDates: readonly string[],
  lessonDate: string,
): boolean {
  if (durationMinutes === SHORT_LESSON_MINUTES) return true;
  return !birthDates.some((birthDate) => needsShortLesson(birthDate, lessonDate));
}
