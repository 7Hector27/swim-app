import { and, asc, eq, gt, inArray, isNull } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { closureCoversDate, yearlyClosureCoversDate } from "@swim-app/shared";

import {
  availabilityConfig,
  availabilityOverrides,
  availabilitySeasons,
  blockedTimes,
  coachAuditLog,
  lessons,
  lessonLocations,
  lessonSwimmers,
  poolClosures,
  poolClosuresYearly,
  poolDriveTimes,
  swimmers,
} from "../db/schema";
import * as schema from "../db/schema";
import { mapConfigRow, mapOverrideRow, mapSeasonRow } from "../lib/availabilityMappers";
import { enqueueLessonEmail } from "./emails/outbox";
import { computeAvailableSlots, getDateInLA } from "../lib/slots";
import { nowUtc as getNowUtc } from "../lib/clock";

// Pool-auto-move engine. When a closure or hide widens the set of
// dates a pool can't host, every upcoming lesson at that pool gets a
// try at moving to the next-priority open pool. Price and balance
// never change — only the lesson's location_id, calendar_sync_status,
// and moved_at. Each successful move enqueues a lesson_rescheduled
// email with movedForClosure=true and writes a household_audit_log
// entry.
//
// Transactional discipline:
//   The engine takes a Tx and does ALL its writes inside it. The caller
//   is expected to own the outer transaction and to run the post-commit
//   fan-out (syncLessonToGoogle + sendLessonEmailOutboxRow) after the tx
//   resolves. Returning `moved` / `needsAttention` lists lets the caller
//   render the toast ("5 moved, 0 need attention") and the hide-pool
//   dialog (lessons that didn't move).

type Tx = PostgresJsDatabase<typeof schema>;

export interface MovedLessonSummary {
  lessonId: string;
  swimmerFirstNames: string[];
  startsAt: string;
  fromLocationId: string;
  fromLocationName: string;
  toLocationId: string;
  toLocationName: string;
  outboxId: string;
}

export interface NeedsAttentionLesson {
  lessonId: string;
  swimmerFirstNames: string[];
  startsAt: string;
  locationId: string;
  locationName: string;
}

export interface PoolAutoMoveResult {
  moved: MovedLessonSummary[];
  needsAttention: NeedsAttentionLesson[];
}

interface MoveReasonClosure {
  kind: "pool_closed";
  closureId?: string;
  closureYearlyId?: string;
}

interface MoveReasonHide {
  kind: "pool_hidden";
}

export type AutoMoveReason = MoveReasonClosure | MoveReasonHide;

export async function autoMoveOneLesson(input: {
  tx: Tx;
  lessonId: string;
  actorId: string;
  reason: AutoMoveReason;
}): Promise<MovedLessonSummary | NeedsAttentionLesson | null> {
  const { tx } = input;
  const lessonRows = await tx
    .select()
    .from(lessons)
    .where(eq(lessons.id, input.lessonId))
    .for("update")
    .limit(1);
  const lesson = lessonRows[0];
  if (!lesson || !isAutoMoveable(lesson) || lesson.locationId === null) return null;
  const context = await loadMoveContext(tx);
  return runMove(input.tx, lesson as LoadedLesson, context, input.reason, input.actorId);
}

export async function autoMoveLessonsForClosure(input: {
  tx: Tx;
  closureId: string;
  locationId: string;
  startDate: string;
  endDate: string;
  actorId: string;
}): Promise<PoolAutoMoveResult> {
  const affected = await selectAffectedLessons(input.tx, input.locationId);
  const inRange = affected.filter((lesson) =>
    closureCoversDate({ startDate: input.startDate, endDate: input.endDate }, getDateInLA(lesson.startsAt)),
  );
  return moveMany(input.tx, inRange, input.actorId, {
    kind: "pool_closed",
    closureId: input.closureId,
  });
}

export async function autoMoveLessonsForYearlyClosure(input: {
  tx: Tx;
  closureYearlyId: string;
  locationId: string;
  rule: { startMonth: number; startDay: number; endMonth: number; endDay: number };
  actorId: string;
}): Promise<PoolAutoMoveResult> {
  const affected = await selectAffectedLessons(input.tx, input.locationId);
  const inRange = affected.filter((lesson) =>
    yearlyClosureCoversDate(input.rule, getDateInLA(lesson.startsAt)),
  );
  return moveMany(input.tx, inRange, input.actorId, {
    kind: "pool_closed",
    closureYearlyId: input.closureYearlyId,
  });
}

export async function autoMoveLessonsForHide(input: {
  tx: Tx;
  locationId: string;
  actorId: string;
}): Promise<PoolAutoMoveResult> {
  const affected = await selectAffectedLessons(input.tx, input.locationId);
  return moveMany(input.tx, affected, input.actorId, { kind: "pool_hidden" });
}

// ── internals ───────────────────────────────────────────────────────────────

type LoadedLesson = typeof lessons.$inferSelect & {
  locationId: string;
  householdId: string;
};

function isAutoMoveable(lesson: typeof lessons.$inferSelect): boolean {
  if (lesson.status !== "pending" && lesson.status !== "approved") return false;
  if (lesson.startsAt <= new Date()) return false;
  if (lesson.anonymizedAt !== null) return false;
  if (lesson.householdId === null || lesson.locationId === null) return false;
  return true;
}

async function selectAffectedLessons(tx: Tx, locationId: string): Promise<LoadedLesson[]> {
  const rows = await tx
    .select()
    .from(lessons)
    .where(
      and(
        eq(lessons.locationId, locationId),
        inArray(lessons.status, ["pending", "approved"]),
        gt(lessons.startsAt, new Date()),
        isNull(lessons.anonymizedAt),
      ),
    )
    .for("update");
  return rows.filter(isAutoMoveable) as LoadedLesson[];
}

async function moveMany(
  tx: Tx,
  lessonsToMove: LoadedLesson[],
  actorId: string,
  reason: AutoMoveReason,
): Promise<PoolAutoMoveResult> {
  if (lessonsToMove.length === 0) {
    return { moved: [], needsAttention: [] };
  }
  const context = await loadMoveContext(tx);
  const moved: MovedLessonSummary[] = [];
  const needsAttention: NeedsAttentionLesson[] = [];
  for (const lesson of lessonsToMove) {
    const result = await runMove(tx, lesson, context, reason, actorId);
    if (result && "outboxId" in result) {
      moved.push(result);
    } else if (result) {
      needsAttention.push(result);
    }
  }
  return { moved, needsAttention };
}

interface MoveContext {
  pools: {
    id: string;
    name: string;
    priority: number;
    isActive: boolean;
    createdAt: Date;
  }[];
  oneOffClosures: { locationId: string; startDate: string; endDate: string }[];
  yearlyClosures: {
    locationId: string;
    startMonth: number;
    startDay: number;
    endMonth: number;
    endDay: number;
  }[];
  blockedTimes: { startsAt: Date; endsAt: Date; locationId: string | null }[];
  driveTimes: {
    fromLocationId: string;
    toLocationId: string;
    minutes: number;
    source: "google" | "manual";
  }[];
  existingLessons: { startsAt: Date; durationMinutes: number; locationId: string }[];
  config: typeof availabilityConfig.$inferSelect;
  seasons: ReturnType<typeof mapSeasonRow>[];
  overrides: ReturnType<typeof mapOverrideRow>[];
}

async function loadMoveContext(tx: Tx): Promise<MoveContext> {
  const [poolRows, closureRows, yearlyRows, blockedRows, bufferRows, existingLessonRows, configRows, seasonRows, overrideRows] =
    await Promise.all([
      tx
        .select({
          id: lessonLocations.id,
          name: lessonLocations.name,
          priority: lessonLocations.priority,
          isActive: lessonLocations.isActive,
          createdAt: lessonLocations.createdAt,
        })
        .from(lessonLocations)
        .where(isNull(lessonLocations.householdId))
        .orderBy(asc(lessonLocations.priority), asc(lessonLocations.createdAt)),
      tx.select().from(poolClosures),
      tx.select().from(poolClosuresYearly),
      tx.select().from(blockedTimes),
      tx.select().from(poolDriveTimes),
      tx
        .select({
          startsAt: lessons.startsAt,
          durationMinutes: lessons.durationMinutes,
          locationId: lessons.locationId,
        })
        .from(lessons)
        .where(inArray(lessons.status, ["pending", "approved"])),
      tx.select().from(availabilityConfig).limit(1),
      tx.select().from(availabilitySeasons),
      tx.select().from(availabilityOverrides),
    ]);
  const config = configRows[0];
  if (!config) {
    throw new Error("poolAutoMove: availability config missing");
  }
  return {
    pools: poolRows,
    oneOffClosures: closureRows.map((row) => ({
      locationId: row.locationId,
      startDate: row.startDate,
      endDate: row.endDate,
    })),
    yearlyClosures: yearlyRows.map((row) => ({
      locationId: row.locationId,
      startMonth: row.startMonth,
      startDay: row.startDay,
      endMonth: row.endMonth,
      endDay: row.endDay,
    })),
    blockedTimes: blockedRows.map((row) => ({
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      locationId: row.locationId,
    })),
    driveTimes: bufferRows.map((row) => ({
      fromLocationId: row.fromLocationId,
      toLocationId: row.toLocationId,
      minutes: row.minutes,
      source: row.source,
    })),
    existingLessons: existingLessonRows.filter(
      (row): row is { startsAt: Date; durationMinutes: number; locationId: string } =>
        row.locationId !== null,
    ),
    config,
    seasons: seasonRows.map(mapSeasonRow),
    overrides: overrideRows.map(mapOverrideRow),
  };
}

async function runMove(
  tx: Tx,
  lesson: LoadedLesson,
  context: MoveContext,
  reason: AutoMoveReason,
  actorId: string,
): Promise<MovedLessonSummary | NeedsAttentionLesson> {
  const fromPool = context.pools.find((pool) => pool.id === lesson.locationId);
  const fromPoolName = fromPool?.name ?? "Pool";
  const laDate = getDateInLA(lesson.startsAt);
  const nowUtc = getNowUtc();

  const swimmerFirstNames = await loadSwimmerFirstNames(tx, lesson.id);

  // Candidate pools: shared, active, not the current pool.
  const candidates = context.pools.filter(
    (pool) => pool.id !== lesson.locationId && pool.isActive,
  );

  for (const candidate of candidates) {
    if (isPoolClosedOnDate(candidate.id, laDate, context)) continue;

    const slotParams = {
      date: laDate,
      durationMinutes: lesson.durationMinutes as 30 | 45 | 60,
      locationId: candidate.id,
      existingLessons: context.existingLessons.filter(
        (other) => other.startsAt.getTime() !== lesson.startsAt.getTime(),
      ),
      blockedTimes: context.blockedTimes,
      poolClosures: context.oneOffClosures
        .filter((closure) => closure.locationId === candidate.id)
        .map((closure) => ({ startDate: closure.startDate, endDate: closure.endDate })),
      yearlyClosures: context.yearlyClosures
        .filter((rule) => rule.locationId === candidate.id)
        .map((rule) => ({
          startMonth: rule.startMonth,
          startDay: rule.startDay,
          endMonth: rule.endMonth,
          endDay: rule.endDay,
        })),
      driveTimes: context.driveTimes,
      config: mapConfigRow(context.config),
      seasons: context.seasons,
      overrides: context.overrides,
      gcalBusyTimes: [] as { startsAt: Date; endsAt: Date }[],
      nowUtc,
      // Auto-move is coach-initiated and operates on already-booked
      // lessons, so the 16-hour notice window doesn't apply.
      skipMinAdvance: true,
    };
    const slots = computeAvailableSlots(slotParams);
    const match = slots.some((slot) => slot.startsAt.getTime() === lesson.startsAt.getTime());
    if (!match) continue;

    // Found a destination. Move the lesson.
    await tx
      .update(lessons)
      .set({
        locationId: candidate.id,
        movedAt: nowUtc,
        calendarSyncStatus: "not_synced",
      })
      .where(eq(lessons.id, lesson.id));

    const outboxId = await enqueueLessonEmail(tx, {
      lessonId: lesson.id,
      event: "lesson_rescheduled",
      actorRole: "coach",
      previousStartsAt: null,
      movedForClosure: true,
    });

    await tx.insert(coachAuditLog).values({
      coachId: actorId,
      actorId,
      action: "lesson_auto_moved",
      payload: {
        lessonId: lesson.id,
        fromLocationId: lesson.locationId,
        toLocationId: candidate.id,
        reason: reason.kind,
        ...(reason.kind === "pool_closed" &&
        "closureId" in reason &&
        reason.closureId !== undefined
          ? { closureId: reason.closureId }
          : {}),
        ...(reason.kind === "pool_closed" &&
        "closureYearlyId" in reason &&
        reason.closureYearlyId !== undefined
          ? { closureYearlyId: reason.closureYearlyId }
          : {}),
      },
    });

    return {
      lessonId: lesson.id,
      swimmerFirstNames,
      startsAt: lesson.startsAt.toISOString(),
      fromLocationId: lesson.locationId,
      fromLocationName: fromPoolName,
      toLocationId: candidate.id,
      toLocationName: candidate.name,
      outboxId,
    };
  }

  return {
    lessonId: lesson.id,
    swimmerFirstNames,
    startsAt: lesson.startsAt.toISOString(),
    locationId: lesson.locationId,
    locationName: fromPoolName,
  };
}

async function loadSwimmerFirstNames(tx: Tx, lessonId: string): Promise<string[]> {
  const rows = await tx
    .select({ firstName: swimmers.firstName })
    .from(lessonSwimmers)
    .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
    .where(and(eq(lessonSwimmers.lessonId, lessonId), isNull(swimmers.archivedAt)))
    .orderBy(swimmers.firstName);
  return rows.map((row) => row.firstName);
}

function isPoolClosedOnDate(
  poolId: string,
  laDate: string,
  context: MoveContext,
): boolean {
  const oneOff = context.oneOffClosures.some(
    (closure) => closure.locationId === poolId && closureCoversDate(closure, laDate),
  );
  if (oneOff) return true;
  return context.yearlyClosures.some(
    (rule) => rule.locationId === poolId && yearlyClosureCoversDate(rule, laDate),
  );
}
