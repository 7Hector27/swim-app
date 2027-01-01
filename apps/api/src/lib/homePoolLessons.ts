import { and, asc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import type { HomePoolHideBlockedLesson } from "@swim-app/shared";

import type { db } from "../db/client";
import { lessonLocations, lessons, lessonSwimmers, swimmers } from "../db/schema";

type Reader = Pick<typeof db, "select">;
type LockTx = Pick<Parameters<Parameters<typeof db.transaction>[0]>[0], "execute">;

function homePoolsLockKey(householdId: string): string {
  return `home-pools:${householdId}`;
}

// Bookings share this lock, and hiding, deleting or moving a home pool takes it
// alone. So a booking that is already going through finishes first, and the pool
// change then sees the new lesson and is blocked (ADR 044). Take it before the
// lesson-day and household-balance locks: that order is the same everywhere.
export async function lockHomePoolsForBooking(tx: LockTx, householdId: string): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock_shared(hashtext(${homePoolsLockKey(householdId)}))`,
  );
}

export async function lockHomePoolsForChange(tx: LockTx, householdId: string): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${homePoolsLockKey(householdId)}))`,
  );
}

// Run after lockHomePoolsForBooking. The checks made before the transaction can
// be out of date by the time the lock is granted.
export async function arePoolsStillBookable(
  tx: Reader,
  locationIds: string[],
  householdId: string,
): Promise<boolean> {
  const bookableRows = await tx
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(
      and(
        inArray(lessonLocations.id, locationIds),
        eq(lessonLocations.isActive, true),
        or(
          isNull(lessonLocations.householdId),
          and(
            eq(lessonLocations.householdId, householdId),
            eq(lessonLocations.approvalStatus, "approved"),
          ),
        ),
      ),
    );
  return bookableRows.length === new Set(locationIds).size;
}

// Upcoming lessons at a pool, soonest first, in the 409 payload shape. Empty
// when the pool is free to move, hide or delete.
export async function loadBlockingLessons(
  reader: Reader,
  poolId: string,
): Promise<HomePoolHideBlockedLesson[]> {
  const blocking = await reader
    .select({ lessonId: lessons.id, startsAt: lessons.startsAt })
    .from(lessons)
    .where(
      and(
        eq(lessons.locationId, poolId),
        gte(lessons.startsAt, new Date()),
        inArray(lessons.status, ["pending", "approved"]),
      ),
    )
    .orderBy(asc(lessons.startsAt));
  if (blocking.length === 0) return [];

  const swimmerRows = await reader
    .select({ lessonId: lessonSwimmers.lessonId, firstName: swimmers.firstName })
    .from(lessonSwimmers)
    .innerJoin(swimmers, eq(swimmers.id, lessonSwimmers.swimmerId))
    .where(inArray(lessonSwimmers.lessonId, blocking.map((lesson) => lesson.lessonId)));
  const namesByLesson = new Map<string, string[]>();
  for (const row of swimmerRows) {
    namesByLesson.set(row.lessonId, [...(namesByLesson.get(row.lessonId) ?? []), row.firstName]);
  }
  return blocking.map((lesson) => ({
    lessonId: lesson.lessonId,
    startsAt: lesson.startsAt.toISOString(),
    swimmerFirstNames: namesByLesson.get(lesson.lessonId) ?? [],
  }));
}
