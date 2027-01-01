// The one way to lock lessons before changing them (ADR 051).
//
// A second request for the same lesson waits here until the first commits, then
// reads what the first one left behind. Take locks in this order everywhere, or
// two requests can block each other: home-pools, lesson-day, lesson rows,
// household-balance.

import { asc, eq, type SQL } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import type * as schema from "../db/schema";
import { lessons } from "../db/schema";

type Tx = PostgresJsDatabase<typeof schema>;
export type LessonRow = typeof lessons.$inferSelect;
export type SeenLesson = Pick<
  LessonRow,
  "id" | "status" | "startsAt" | "durationMinutes" | "locationId" | "householdId"
>;

export const LESSON_CHANGED = "lesson_changed";

// Locks every lesson that still matches once the wait is over. Ordered by id so
// two requests that share several lessons take them in the same order.
export async function lockLessons(tx: Tx, where: SQL | undefined): Promise<LessonRow[]> {
  return tx.select().from(lessons).where(where).orderBy(asc(lessons.id)).for("update");
}

export function hasLessonChanged(seen: SeenLesson, current: SeenLesson): boolean {
  return (
    seen.status !== current.status ||
    seen.startsAt.getTime() !== current.startsAt.getTime() ||
    seen.durationMinutes !== current.durationMinutes ||
    seen.locationId !== current.locationId ||
    seen.householdId !== current.householdId
  );
}

// Locks a lesson the request already read. Null means someone changed it in
// between: stop, write nothing, and answer 409 LESSON_CHANGED.
export async function lockUnchangedLesson(tx: Tx, seen: SeenLesson): Promise<LessonRow | null> {
  const [current] = await lockLessons(tx, eq(lessons.id, seen.id));
  if (!current || hasLessonChanged(seen, current)) return null;
  return current;
}
