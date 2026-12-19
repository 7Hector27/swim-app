import { and, inArray, isNull, sql } from "drizzle-orm";

import { db } from "../db/client";
import { lessons, lessonSwimmers, swimmers } from "../db/schema";

// Shape surfaced on each lesson-tied balance history row. The parent and
// coach ledger routes both fetch this via loadLessonLedgerMeta so the
// enhanced display label ("Lesson · Lily, Aldito · Dec 16, 4:30 PM")
// renders identically from either endpoint.
export interface LessonLedgerMeta {
  lessonStartsAt: string;
  lessonDurationMinutes: number;
  lessonSwimmerNames: string | null;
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

  // One query joins lessons to lesson_swimmers → swimmers and aggregates
  // swimmer first names per lesson. Ordering by first name keeps the
  // label deterministic across refetches.
  const rows = await db
    .select({
      id: lessons.id,
      startsAt: lessons.startsAt,
      durationMinutes: lessons.durationMinutes,
      swimmerNames: sql<string | null>`
        (SELECT STRING_AGG(${swimmers.firstName}, ', ' ORDER BY ${swimmers.firstName})
         FROM ${lessonSwimmers}
         INNER JOIN ${swimmers} ON ${swimmers.id} = ${lessonSwimmers.swimmerId}
         WHERE ${lessonSwimmers.lessonId} = ${lessons.id})
      `.as("swimmer_names"),
    })
    .from(lessons)
    .where(and(inArray(lessons.id, [...lessonIds]), isNull(lessons.anonymizedAt)));

  for (const row of rows) {
    result.set(row.id, {
      lessonStartsAt: row.startsAt.toISOString(),
      lessonDurationMinutes: row.durationMinutes,
      lessonSwimmerNames: row.swimmerNames,
    });
  }
  return result;
}
