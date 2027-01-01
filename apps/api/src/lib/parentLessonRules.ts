// Rules for lessons a parent books (ADR 043). The coach can book any shape, so
// coach routes never call this.

import { eq } from "drizzle-orm";
import { isLengthAllowedForAges, type LessonDurationMinutes } from "@swim-app/shared";

import { db } from "../db/client";
import { households } from "../db/schema";
import { getDateInLA } from "./slots";

export type ParentLessonRuleViolation =
  | "four_kid_lessons_not_allowed"
  | "swimmer_needs_short_lesson";

export interface ParentLessonShape {
  startsAt: Date;
  durationMinutes: LessonDurationMinutes;
  swimmerIds: string[];
}

export function breaksShortLessonRule(
  lesson: ParentLessonShape,
  birthDateById: ReadonlyMap<string, string>,
): boolean {
  const birthDates = lesson.swimmerIds
    .map((swimmerId) => birthDateById.get(swimmerId))
    .filter((birthDate): birthDate is string => birthDate !== undefined);
  return !isLengthAllowedForAges(
    lesson.durationMinutes,
    birthDates,
    getDateInLA(lesson.startsAt),
  );
}

// First rule any of these lessons breaks, or null when all can be booked.
export async function findParentLessonRuleViolation(
  parentLessons: ParentLessonShape[],
  birthDateById: ReadonlyMap<string, string>,
  householdId: string,
): Promise<ParentLessonRuleViolation | null> {
  if (parentLessons.some((lesson) => lesson.swimmerIds.length === 4)) {
    const householdRows = await db
      .select({ allowFourKidLessons: households.allowFourKidLessons })
      .from(households)
      .where(eq(households.id, householdId))
      .limit(1);
    if (householdRows[0]?.allowFourKidLessons !== true) return "four_kid_lessons_not_allowed";
  }
  if (parentLessons.some((lesson) => breaksShortLessonRule(lesson, birthDateById))) {
    return "swimmer_needs_short_lesson";
  }
  return null;
}
