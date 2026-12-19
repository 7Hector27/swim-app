import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { LessonType } from "@swim-app/shared";

import { db } from "../db/client";
import { lessonLocations, lessons, lessonSwimmers, swimmers } from "../db/schema";

// Shape surfaced on each lesson-tied balance history row. The parent and
// coach ledger routes both fetch this via loadLessonLedgerMeta so the
// enhanced display label ("Lesson · Lily, Aldito · Dec 16, 4:30 PM")
// renders identically from either endpoint. lessonLocationName is null
// when the pool was deleted (FK is ON DELETE SET NULL on lessons).
export interface LessonLedgerMeta {
  lessonStartsAt: string;
  lessonDurationMinutes: number;
  lessonType: LessonType;
  lessonSwimmerCount: number;
  lessonSwimmerNames: string | null;
  lessonLocationName: string | null;
}

// Fetches lesson metadata for a set of lesson ids pulled off ledger rows.
// Returns a map keyed by lesson id so callers can merge by lookup. Lessons
// that are anonymized (ADR 034) are excluded — the ledger row keeps its
// generic label in that case.
export async function loadLessonLedgerMeta(
  lessonIds: readonly string[],
): Promise<Map<string, LessonLedgerMeta>> {
  const result = new Map<string, LessonLedgerMeta>();
  if (lessonIds.length === 0) return result;

  // One query joins lessons to lesson_locations and aggregates swimmer
  // first names per lesson in a correlated subquery. Ordering by first
  // name keeps the label deterministic across refetches.
  const rows = await db
    .select({
      id: lessons.id,
      startsAt: lessons.startsAt,
      durationMinutes: lessons.durationMinutes,
      type: lessons.type,
      locationName: lessonLocations.name,
      swimmerNames: sql<string | null>`
        (SELECT STRING_AGG(${swimmers.firstName}, ', ' ORDER BY ${swimmers.firstName})
         FROM ${lessonSwimmers}
         INNER JOIN ${swimmers} ON ${swimmers.id} = ${lessonSwimmers.swimmerId}
         WHERE ${lessonSwimmers.lessonId} = ${lessons.id})
      `.as("swimmer_names"),
      swimmerCount: sql<number>`
        (SELECT COUNT(*)::int
         FROM ${lessonSwimmers}
         WHERE ${lessonSwimmers.lessonId} = ${lessons.id})
      `.as("swimmer_count"),
    })
    .from(lessons)
    .leftJoin(lessonLocations, eq(lessonLocations.id, lessons.locationId))
    .where(and(inArray(lessons.id, [...lessonIds]), isNull(lessons.anonymizedAt)));

  for (const row of rows) {
    result.set(row.id, {
      lessonStartsAt: row.startsAt.toISOString(),
      lessonDurationMinutes: row.durationMinutes,
      lessonType: row.type,
      lessonSwimmerCount: row.swimmerCount,
      lessonSwimmerNames: row.swimmerNames,
      lessonLocationName: row.locationName,
    });
  }
  return result;
}
