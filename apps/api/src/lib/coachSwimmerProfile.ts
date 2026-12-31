import { and, asc, count, eq, inArray, isNotNull, lte, min } from "drizzle-orm";
import type { CoachSwimmerLessonStats, CoachSwimmerRecentBests } from "@swim-app/shared";

import { db } from "../db/client";
import { lessonSwimmers, lessons, meetSwims, meets } from "../db/schema";

export interface TimedMeetSwim {
  meetId: string;
  meetName: string;
  swumOn: string;
  createdAt: Date;
  eventDistance: number;
  eventStroke: string;
  course: string;
  timeHundredths: number;
}

// The newest meet that still holds at least one of the swimmer's current
// personal bests, and how many it holds. Ties on time keep the earlier swim,
// because matching a best is not a new best. An event's first swim beat nothing,
// so it doesn't count.
export function newestMeetWithPersonalBests(
  swims: readonly TimedMeetSwim[],
): CoachSwimmerRecentBests | null {
  // Same order as the times history, so the two never disagree.
  const oldestFirst = [...swims].sort(
    (swimA, swimB) =>
      swimA.swumOn.localeCompare(swimB.swumOn) ||
      swimA.createdAt.getTime() - swimB.createdAt.getTime(),
  );
  const bestByEvent = new Map<string, { swim: TimedMeetSwim; beatAnEarlierSwim: boolean }>();
  for (const swim of oldestFirst) {
    const key = `${swim.eventDistance}|${swim.eventStroke}|${swim.course}`;
    const best = bestByEvent.get(key);
    if (best === undefined || swim.timeHundredths < best.swim.timeHundredths) {
      bestByEvent.set(key, { swim, beatAnEarlierSwim: best !== undefined });
    }
  }

  const bests = Array.from(bestByEvent.values()).flatMap(({ swim, beatAnEarlierSwim }) =>
    beatAnEarlierSwim ? [swim] : [],
  );
  const newest = bests.reduce<TimedMeetSwim | null>(
    (latest, swim) => (latest === null || swim.swumOn > latest.swumOn ? swim : latest),
    null,
  );
  if (newest === null) return null;

  return {
    count: bests.filter((swim) => swim.meetId === newest.meetId).length,
    meetId: newest.meetId,
    meetName: newest.meetName,
    swumOn: newest.swumOn,
  };
}

// Lessons that have already started and weren't called off. Matches the
// "last lesson" rule in coachSwimmerList.ts so the two never disagree.
function countedLessonsWhere(swimmerId: string, now: Date) {
  return and(
    eq(lessonSwimmers.swimmerId, swimmerId),
    lte(lessons.startsAt, now),
    inArray(lessons.status, ["approved", "completed"]),
  );
}

// When each of those lessons started, oldest first.
export async function fetchLessonStarts(swimmerId: string, now: Date): Promise<Date[]> {
  const rows = await db
    .select({ startsAt: lessons.startsAt })
    .from(lessonSwimmers)
    .innerJoin(lessons, eq(lessons.id, lessonSwimmers.lessonId))
    .where(countedLessonsWhere(swimmerId, now))
    .orderBy(asc(lessons.startsAt));
  return rows.map((row) => row.startsAt);
}

export async function fetchLessonStats(
  swimmerId: string,
  now: Date,
): Promise<CoachSwimmerLessonStats> {
  const rows = await db
    .select({ total: count(), firstStartsAt: min(lessons.startsAt) })
    .from(lessonSwimmers)
    .innerJoin(lessons, eq(lessons.id, lessonSwimmers.lessonId))
    .where(countedLessonsWhere(swimmerId, now));
  const row = rows[0];
  return {
    completedCount: row?.total ?? 0,
    firstLessonAt: row?.firstStartsAt ? new Date(row.firstStartsAt).toISOString() : null,
  };
}

export async function fetchRecentBests(
  swimmerId: string,
): Promise<CoachSwimmerRecentBests | null> {
  const rows = await db
    .select({
      meetId: meets.id,
      meetName: meets.name,
      swumOn: meetSwims.swumOn,
      createdAt: meetSwims.createdAt,
      eventDistance: meetSwims.eventDistance,
      eventStroke: meetSwims.eventStroke,
      course: meetSwims.course,
      timeHundredths: meetSwims.timeHundredths,
    })
    .from(meetSwims)
    .innerJoin(meets, eq(meets.id, meetSwims.meetId))
    .where(
      and(
        eq(meetSwims.swimmerId, swimmerId),
        eq(meetSwims.swimType, "meet"),
        eq(meetSwims.isDq, false),
        isNotNull(meetSwims.timeHundredths),
      ),
    );
  const timed = rows.flatMap((row) =>
    row.timeHundredths === null ? [] : [{ ...row, timeHundredths: row.timeHundredths }],
  );
  return newestMeetWithPersonalBests(timed);
}
