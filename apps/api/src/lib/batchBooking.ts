// Batch booking primitives extracted from `apps/api/src/routes/lessons.ts`
// (ADR 030). The parent batch routes delegate to `previewBatch` and
// `submitBatch` here; the coach batch routes plug the same pipeline with a
// few knobs (skipMinAdvance, pool fallback, chargeType, lessonStatus,
// initiatedBy) so there is one source of truth for the slot classification,
// advisory locks, balance check, inserts, outbox write, and audit trail.

import { and, eq, inArray, sql } from "drizzle-orm";
import type {
  BatchConflictPick,
  BatchPickState,
  BatchPreviewBody,
  BatchPreviewPick,
  BatchSubmitBody,
  LessonDurationMinutes,
  SwimmerCount,
} from "@swim-app/shared";
import {
  BATCH_LESSON_MAX,
  BATCH_LESSON_MIN,
  StoredWeeklyPatternSchema,
  type StoredWeeklyPattern,
  isAfterBookingWindow,
  priceForLesson,
} from "@swim-app/shared";
import { db } from "../db/client";
import { requireLiveLocationId } from "../db/liveLesson";
import {
  availabilityConfig,
  availabilityOverrides,
  availabilitySeasons,
  blockedTimes,
  bookingBatches,
  householdAuditLog,
  householdMembers,
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  swimmers,
  travelBufferOverrides,
} from "../db/schema";
import {
  computeAvailableSlots,
  diagnoseSlotRejection,
  getDateInLA,
} from "./slots";
import {
  fetchPoolClosures,
  fetchPoolClosuresYearly,
  selectClosuresForLocation,
  selectYearlyClosuresForLocation,
  type PoolClosureForSlots,
  type PoolClosureYearlyForSlots,
} from "./availabilityQueries";
import {
  applyWeeklyOverridesAndSkips,
  expandWeeklyCandidates,
  slotRejectionToPickState,
  type Candidate,
} from "./batchCandidates";
import { mapConfigRow, mapOverrideRow, mapSeasonRow } from "./availabilityMappers";
import { needsApproval, notifyBatchBookingCreated } from "./lessonApproval";
import { applyLedgerEntry, getHouseholdBalance } from "../services/balance";
import { isActiveSwimmer } from "../db/queries";

// ── Error classes ───────────────────────────────────────────────────────────
// Thrown from inside db.transaction() so Drizzle rolls back the
// booking_batches insert. Returning a tagged object from the callback would
// commit; only an exception triggers rollback.

export class BatchPicksConflictError extends Error {
  constructor(readonly conflicts: BatchConflictPick[]) {
    super("picks_conflict");
    this.name = "BatchPicksConflictError";
  }
}

// ADR 036 Phase 4: batch bookings are all-or-nothing on the household
// balance. Sum of per-lesson prices is computed under the household balance
// lock; if balance is below the total, the whole batch rolls back and the
// caller sees 422 insufficient_balance with the shortfall.
export class BatchInsufficientBalanceError extends Error {
  constructor(
    readonly balanceCents: number,
    readonly totalPriceCents: number,
  ) {
    super("insufficient_balance");
    this.name = "BatchInsufficientBalanceError";
  }
}

// ── Shared context ──────────────────────────────────────────────────────────

export interface BatchContext {
  config: typeof availabilityConfig.$inferSelect;
  seasons: ReturnType<typeof mapSeasonRow>[];
  overrides: ReturnType<typeof mapOverrideRow>[];
  blocked: { startsAt: Date; endsAt: Date; locationId: string | null }[];
  // Per-location closures loaded alongside blocked_times, filtered down to
  // each pick's own location when fed into the slot engine (coach-side pool
  // fallback can route different picks to different pools).
  closures: PoolClosureForSlots[];
  yearlyClosures: PoolClosureYearlyForSlots[];
  buffers: { fromLocationId: string; toLocationId: string; bufferMinutes: number }[];
  dbLessons: { startsAt: Date; durationMinutes: number; locationId: string }[];
  nowUtc: Date;
}

export interface ClassifyOptions {
  // Coach-only: skip the 16-hour booking-min-advance check (ADR 029). The
  // "past" and "too_far" checks always apply; this flag only disables the
  // "too_soon" gate below now+minAdvanceHours.
  skipMinAdvance?: boolean;
}

export function classifyBatchPick(
  candidate: Candidate,
  allCandidates: Candidate[],
  locationId: string,
  ctx: BatchContext,
  opts: ClassifyOptions = {},
): { state: BatchPickState; reason?: string } {
  const startsAtMs = candidate.startsAt.getTime();
  const nowMs = ctx.nowUtc.getTime();
  const skipMinAdvance = opts.skipMinAdvance === true;
  const minAdvMs = ctx.config.bookingMinAdvanceHours * 60 * 60 * 1000;

  if (startsAtMs < nowMs) return { state: "past", reason: "too_soon" };
  if (isAfterBookingWindow(candidate.startsAt, ctx.nowUtc, ctx.config.bookingMaxAdvanceWeeks)) {
    return { state: "not_open_yet", reason: "too_far" };
  }
  if (!skipMinAdvance && startsAtMs < nowMs + minAdvMs) {
    return { state: "too_soon", reason: "too_soon" };
  }

  const laDate = getDateInLA(candidate.startsAt);
  // Fold every other candidate in as an "existing lesson" at ITS OWN length,
  // so overlap and buffer checks respect per-pick duration (e.g. a 45-min
  // pick blocks a later 30-min pick that lands inside its span).
  const otherFoldIn = allCandidates
    .filter((other) => other.index !== candidate.index)
    .map((other) => ({
      startsAt: other.startsAt,
      durationMinutes: other.durationMinutes,
      locationId,
    }));
  const slotParams = {
    date: laDate,
    durationMinutes: candidate.durationMinutes,
    locationId,
    existingLessons: [...ctx.dbLessons, ...otherFoldIn],
    blockedTimes: ctx.blocked,
    poolClosures: selectClosuresForLocation(ctx.closures, locationId),
    yearlyClosures: selectYearlyClosuresForLocation(ctx.yearlyClosures, locationId),
    travelBufferOverrides: ctx.buffers,
    config: mapConfigRow(ctx.config),
    seasons: ctx.seasons,
    overrides: ctx.overrides,
    gcalBusyTimes: [],
    nowUtc: ctx.nowUtc,
    skipMinAdvance,
  };
  const availableSlots = computeAvailableSlots(slotParams);
  const matches = availableSlots.some((slot) => slot.startsAt.getTime() === startsAtMs);
  if (matches) return { state: "available" };

  const reason = diagnoseSlotRejection(slotParams, startsAtMs);
  let state = slotRejectionToPickState(reason);
  // Promote generic unavailability to conflicts_batch when the overlap is
  // specifically with another pick in the same submission.
  if (state === "unavailable") {
    const myEnd = startsAtMs + candidate.durationMinutes * 60_000;
    const overlapsAnotherPick = otherFoldIn.some((other) => {
      const otherEnd = other.startsAt.getTime() + other.durationMinutes * 60_000;
      return startsAtMs < otherEnd && myEnd > other.startsAt.getTime();
    });
    if (overlapsAnotherPick) state = "conflicts_batch";
  }
  return { state, reason };
}

export function suggestionsForPick(
  candidate: Candidate,
  allCandidates: Candidate[],
  locationId: string,
  ctx: BatchContext,
  opts: ClassifyOptions = {},
): { startsAt: string }[] {
  const skipMinAdvance = opts.skipMinAdvance === true;
  const laDate = getDateInLA(candidate.startsAt);
  const otherFoldIn = allCandidates
    .filter((other) => other.index !== candidate.index)
    .map((other) => ({
      startsAt: other.startsAt,
      durationMinutes: other.durationMinutes,
      locationId,
    }));
  const slotParams = {
    date: laDate,
    durationMinutes: candidate.durationMinutes,
    locationId,
    existingLessons: [...ctx.dbLessons, ...otherFoldIn],
    blockedTimes: ctx.blocked,
    poolClosures: selectClosuresForLocation(ctx.closures, locationId),
    yearlyClosures: selectYearlyClosuresForLocation(ctx.yearlyClosures, locationId),
    travelBufferOverrides: ctx.buffers,
    config: mapConfigRow(ctx.config),
    seasons: ctx.seasons,
    overrides: ctx.overrides,
    gcalBusyTimes: [],
    nowUtc: ctx.nowUtc,
    skipMinAdvance,
  };
  const available = computeAvailableSlots(slotParams);
  const targetMs = candidate.startsAt.getTime();
  return available
    .map((slot) => ({ startsAt: slot.startsAt, delta: Math.abs(slot.startsAt.getTime() - targetMs) }))
    .sort((a, b) => a.delta - b.delta)
    .slice(0, 3)
    .map((entry) => ({ startsAt: entry.startsAt.toISOString() }));
}

// Union of every swimmer referenced by a batch body — manual mode flattens
// across picks, weekly mode flattens across pattern entries. Each pick (or
// pattern entry) owns its own set per ADR 030 phase 2.
export function collectBatchSwimmerIds(body: BatchPreviewBody | BatchSubmitBody): string[] {
  const seen = new Set<string>();
  if (body.mode === "manual") {
    for (const pick of body.picks) for (const id of pick.swimmerIds) seen.add(id);
  } else {
    for (const pair of body.pattern) for (const id of pair.swimmerIds) seen.add(id);
  }
  return Array.from(seen);
}

export type BatchGuardResult =
  | { ok: true }
  | { ok: false; status: number; error: string };

// Validates household + swimmer + location ownership shared across parent
// and coach batch flows. The parent route additionally requires
// body.householdId === callerHouseholdId before calling — coach routes
// pick body.householdId directly off the request body.
export async function assertBatchHouseholdAndSwimmers(
  body: BatchPreviewBody | BatchSubmitBody,
  householdId: string,
): Promise<BatchGuardResult> {
  const batchSwimmerIds = collectBatchSwimmerIds(body);
  const swimmerRows = await db
    .select({ id: swimmers.id, householdId: swimmers.householdId })
    .from(swimmers)
    .where(and(isActiveSwimmer, inArray(swimmers.id, batchSwimmerIds)));
  if (swimmerRows.length !== batchSwimmerIds.length) {
    return { ok: false, status: 422, error: "One or more swimmers not found or archived" };
  }
  if (swimmerRows.some((swimmer) => swimmer.householdId !== householdId)) {
    return { ok: false, status: 422, error: "All swimmers must belong to your household" };
  }
  const locationRows = await db
    .select({ id: lessonLocations.id, householdId: lessonLocations.householdId })
    .from(lessonLocations)
    .where(and(eq(lessonLocations.id, body.locationId), eq(lessonLocations.isActive, true)))
    .limit(1);
  const location = locationRows[0];
  if (!location) {
    return { ok: false, status: 422, error: "Location not found or inactive" };
  }
  if (location.householdId !== null && location.householdId !== householdId) {
    return { ok: false, status: 403, error: "not_your_home_pool" };
  }
  return { ok: true };
}

// ── Preview ────────────────────────────────────────────────────────────────

export interface PreviewBatchArgs {
  body: BatchPreviewBody;
  householdId: string;
  nowUtc: Date;
  // Default false (parent). Coach sets true so the 16-hour notice window
  // doesn't flag picks.
  skipMinAdvance?: boolean;
}

export type PreviewBatchResult =
  | { kind: "ok"; needsApproval: boolean; picks: BatchPreviewPick[] }
  | { kind: "no_config" };

export async function previewBatch(args: PreviewBatchArgs): Promise<PreviewBatchResult> {
  const { body, householdId, nowUtc } = args;
  const skipMinAdvance = args.skipMinAdvance === true;

  const [
    configRows,
    seasonRows,
    overrideRows,
    blockedRows,
    bufferRows,
    existingLessonRows,
    closureRows,
    yearlyClosureRows,
  ] = await Promise.all([
    db.select().from(availabilityConfig).limit(1),
    db.select().from(availabilitySeasons),
    db.select().from(availabilityOverrides),
    db.select().from(blockedTimes),
    db.select().from(travelBufferOverrides),
    db
      .select({
        startsAt: lessons.startsAt,
        durationMinutes: lessons.durationMinutes,
        locationId: lessons.locationId,
      })
      .from(lessons)
      .where(inArray(lessons.status, ["pending", "approved"]))
      // Live pending/approved lessons — narrow per ADR 034.
      .then((rows) => rows.map(requireLiveLocationId)),
    fetchPoolClosures(),
    fetchPoolClosuresYearly(),
  ]);
  const config = configRows[0];
  if (!config) {
    return { kind: "no_config" };
  }

  const ctx: BatchContext = {
    config,
    seasons: seasonRows.map(mapSeasonRow),
    overrides: overrideRows.map(mapOverrideRow),
    blocked: blockedRows.map((row) => ({ startsAt: row.startsAt, endsAt: row.endsAt, locationId: row.locationId })),
    closures: closureRows,
    yearlyClosures: yearlyClosureRows,
    buffers: bufferRows.map((row) => ({
      fromLocationId: row.fromLocationId,
      toLocationId: row.toLocationId,
      bufferMinutes: row.bufferMinutes,
    })),
    dbLessons: existingLessonRows.map((row) => ({
      startsAt: row.startsAt,
      durationMinutes: row.durationMinutes,
      locationId: row.locationId,
    })),
    nowUtc,
  };

  const candidates: Candidate[] = body.mode === "manual"
    ? body.picks.map((pick, index) => ({
        index,
        startsAt: new Date(pick.startsAt),
        durationMinutes: pick.durationMinutes,
        swimmerIds: pick.swimmerIds,
      }))
    : expandWeeklyCandidates({
        pattern: body.pattern,
        startDate: body.startDate,
        weeks: body.weeks,
      });

  const approvalRequired = await needsApproval(householdId, body.locationId, db);

  const picks: BatchPreviewPick[] = candidates.map((candidate) => {
    const classified = classifyBatchPick(
      candidate,
      candidates,
      body.locationId,
      ctx,
      { skipMinAdvance },
    );
    const base: BatchPreviewPick = {
      index: candidate.index,
      startsAt: candidate.startsAt.toISOString(),
      durationMinutes: candidate.durationMinutes,
      swimmerIds: candidate.swimmerIds,
      state: classified.state,
    };
    if (classified.state === "available") return base;
    if (classified.reason) base.reason = classified.reason;
    // Suggestions only when the day has an open teaching window at all.
    // past / too_soon / not_open_yet are not time-of-day failures, so no
    // same-day replacements will help, so the field is omitted.
    const suggestable: BatchPickState[] = [
      "unavailable",
      "outside_hours",
      "blocked_time",
      "day_closed",
      "conflicts_batch",
    ];
    if (suggestable.includes(classified.state)) {
      const suggestions = suggestionsForPick(
        candidate,
        candidates,
        body.locationId,
        ctx,
        { skipMinAdvance },
      );
      if (suggestions.length > 0) base.suggestions = suggestions;
    }
    return base;
  });

  return { kind: "ok", needsApproval: approvalRequired, picks };
}

// ── Submit ─────────────────────────────────────────────────────────────────

export interface SubmitBatchArgs {
  body: BatchSubmitBody;
  householdId: string;
  profileId: string;
  nowUtc: Date;
  // Default false (parent). Coach sets true to bypass the 16-hour notice.
  skipMinAdvance?: boolean;
}

export interface SubmitBatchOk {
  kind: "ok";
  batch: typeof bookingBatches.$inferSelect;
  lessons: (typeof lessons.$inferSelect)[];
  outboxId: string;
  coachNotificationId: string | null;
}

export type SubmitBatchResult =
  | SubmitBatchOk
  | { kind: "no_config" }
  | { kind: "picks_underflow" }
  | { kind: "picks_overflow" }
  | { kind: "picks_conflict"; conflicts: BatchConflictPick[] }
  | { kind: "insufficient_balance"; balanceCents: number; totalPriceCents: number };

export async function submitBatch(args: SubmitBatchArgs): Promise<SubmitBatchResult> {
  const { body, householdId, profileId, nowUtc } = args;
  const skipMinAdvance = args.skipMinAdvance === true;

  // Compute final picks after applying weekly skips + overrides.
  let finalPicks: Candidate[];
  if (body.mode === "manual") {
    finalPicks = body.picks.map((pick, index) => ({
      index,
      startsAt: new Date(pick.startsAt),
      durationMinutes: pick.durationMinutes,
      swimmerIds: pick.swimmerIds,
    }));
  } else {
    const expanded = expandWeeklyCandidates({
      pattern: body.pattern,
      startDate: body.startDate,
      weeks: body.weeks,
    });
    finalPicks = applyWeeklyOverridesAndSkips(expanded, body.overrides, body.skips);
  }

  if (finalPicks.length < BATCH_LESSON_MIN) {
    return { kind: "picks_underflow" };
  }
  if (finalPicks.length > BATCH_LESSON_MAX) {
    return { kind: "picks_overflow" };
  }

  const [configRows, seasonRows, overrideRowsFetch] = await Promise.all([
    db.select().from(availabilityConfig).limit(1),
    db.select().from(availabilitySeasons),
    db.select().from(availabilityOverrides),
  ]);
  const config = configRows[0];
  if (!config) {
    return { kind: "no_config" };
  }
  const seasons = seasonRows.map(mapSeasonRow);
  const overrides = overrideRowsFetch.map(mapOverrideRow);

  // Ascending unique LA dates for the deterministic lock order.
  const uniqueDates = Array.from(
    new Set(finalPicks.map((pick) => getDateInLA(pick.startsAt))),
  ).sort();
  const picksAsc = [...finalPicks].sort(
    (a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
  );

  try {
    const result = await db.transaction(async (tx) => {
      // Shape matches the shared BatchPatternPairSchema so one Zod schema
      // validates on write (here, defense in depth after the body parse) and
      // on read (via parseStoredWeeklyPattern).
      const weeklyPatternForInsert: StoredWeeklyPattern | null =
        body.mode === "weekly"
          ? StoredWeeklyPatternSchema.parse(
              body.pattern.map((pair) => ({
                weekday: pair.weekday,
                timeOfDay: pair.timeOfDay,
                durationMinutes: pair.durationMinutes,
                // Per-entry swimmers (ADR 030 phase 2) must round-trip
                // through the stored pattern so cancel-remaining + any
                // future re-expansion can rebuild each candidate's swimmer
                // set from the batch row.
                swimmerIds: pair.swimmerIds,
              })),
            )
          : null;

      const batchRows = await tx
        .insert(bookingBatches)
        .values(
          body.mode === "weekly"
            ? {
                householdId,
                createdBy: profileId,
                mode: "weekly" as const,
                weeklyPattern: weeklyPatternForInsert,
                weeklyStartDate: body.startDate,
                weeklyWeeks: body.weeks,
              }
            : {
                householdId,
                createdBy: profileId,
                mode: "manual" as const,
              },
        )
        .returning();
      const batch = batchRows[0]!;

      for (const laDate of uniqueDates) {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${"lesson-day:" + laDate}))`,
        );
      }
      // Per-household balance lock, taken strictly after all the per-day
      // locks (ADR 036 §1). This batch's day locks → balance lock is a
      // superset of the single-lesson acquire order so there is still one
      // consistent global ordering across all booking paths.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${"household-balance:" + householdId}))`,
      );

      const [blockedRows, bufferRows, existingLessonRows, closureRows, yearlyClosureRows] = await Promise.all([
        tx.select().from(blockedTimes),
        tx.select().from(travelBufferOverrides),
        tx
          .select({
            startsAt: lessons.startsAt,
            durationMinutes: lessons.durationMinutes,
            locationId: lessons.locationId,
          })
          .from(lessons)
          .where(inArray(lessons.status, ["pending", "approved"]))
          // Live pending/approved lessons — narrow per ADR 034.
          .then((rows) => rows.map(requireLiveLocationId)),
        fetchPoolClosures(tx),
        fetchPoolClosuresYearly(tx),
      ]);

      const ctx: BatchContext = {
        config,
        seasons,
        overrides,
        blocked: blockedRows.map((row) => ({ startsAt: row.startsAt, endsAt: row.endsAt, locationId: row.locationId })),
        closures: closureRows,
        yearlyClosures: yearlyClosureRows,
        buffers: bufferRows.map((row) => ({
          fromLocationId: row.fromLocationId,
          toLocationId: row.toLocationId,
          bufferMinutes: row.bufferMinutes,
        })),
        dbLessons: existingLessonRows.map((row) => ({
          startsAt: row.startsAt,
          durationMinutes: row.durationMinutes,
          locationId: row.locationId,
        })),
        nowUtc,
      };

      const conflicts: BatchConflictPick[] = [];
      for (const pick of picksAsc) {
        const classified = classifyBatchPick(
          pick,
          picksAsc,
          body.locationId,
          ctx,
          { skipMinAdvance },
        );
        if (classified.state !== "available") {
          const conflict: BatchConflictPick = {
            index: pick.index,
            startsAt: pick.startsAt.toISOString(),
            state: classified.state,
          };
          if (classified.reason) conflict.reason = classified.reason;
          conflicts.push(conflict);
        }
      }
      if (conflicts.length > 0) {
        // Throw a tagged class so the enclosing db.transaction() rolls back
        // the booking_batches insert we did above. Returning a tagged
        // object would commit; only an exception triggers Drizzle's
        // rollback.
        throw new BatchPicksConflictError(conflicts);
      }

      // ADR 036 Phase 4: all-or-nothing on the total. Sum per-lesson prices
      // (one row per lesson, never a single row for the batch total — the
      // ledger history keeps refunds per-lesson-scoped).
      const totalPriceCents = picksAsc.reduce(
        (sum, pick) =>
          sum +
          priceForLesson(
            pick.durationMinutes as LessonDurationMinutes,
            pick.swimmerIds.length as SwimmerCount,
          ),
        0,
      );
      const balanceCents = await getHouseholdBalance(householdId, tx);
      if (balanceCents < totalPriceCents) {
        // Same mechanic as BatchPicksConflictError — exception rolls the
        // whole thing back, the outer catch maps to 422.
        throw new BatchInsufficientBalanceError(balanceCents, totalPriceCents);
      }

      const approvalRequired = await needsApproval(householdId, body.locationId, tx);
      const now = new Date();
      const noticeMs = config.bookingMinAdvanceHours * 60 * 60 * 1000;

      // Generate each lesson's id up front so every downstream insert and
      // payload mapping (lesson_swimmers rows, per-lesson email names,
      // approved-id snapshot) can key by the pick's own id. No positional
      // zipping between the insert's returning array and picksAsc.
      const picksWithIds = picksAsc.map((pick) => ({
        ...pick,
        id: crypto.randomUUID() as string,
      }));

      const insertedLessons = await tx
        .insert(lessons)
        .values(
          picksWithIds.map((pick) => ({
            id: pick.id,
            householdId,
            locationId: body.locationId,
            startsAt: pick.startsAt,
            durationMinutes: pick.durationMinutes,
            // Per-lesson type derivation (ADR 030 phase 2): private when a
            // single swimmer, family when two or more. Lets one batch mix
            // private and family rows under one booking.
            type: (pick.swimmerIds.length === 1 ? "private" : "family") as
              | "private"
              | "family",
            status: (approvalRequired ? "pending" : "approved") as "pending" | "approved",
            requestedBy: profileId,
            batchId: batch.id,
            ...(approvalRequired
              ? { expiresAt: new Date(pick.startsAt.getTime() - noticeMs) }
              : { approvedAt: now, approvedBy: null }),
          })),
        )
        .returning();

      await tx.insert(lessonSwimmers).values(
        picksWithIds.flatMap((pick) =>
          pick.swimmerIds.map((swimmerId) => ({ lessonId: pick.id, swimmerId })),
        ),
      );

      // ADR 036 §4: one lesson_charge ledger row per lesson, never a single
      // row for the batch total. Each row's lesson_id points at exactly one
      // lesson so a cancel of one lesson out of a batch reads that lesson's
      // charge row and refunds exactly that amount, leaving the rest of the
      // batch's charges untouched.
      for (const pick of picksWithIds) {
        const pickPrice = priceForLesson(
          pick.durationMinutes as LessonDurationMinutes,
          pick.swimmerIds.length as SwimmerCount,
        );
        await applyLedgerEntry(tx, {
          entryType: "lesson_charge",
          householdId,
          actorId: profileId,
          lessonId: pick.id,
          amountCents: -pickPrice,
        });
      }

      // Approved lessons: snapshot calendar_sequence (0) into the payload
      // and bump to 1 for the next REQUEST, set calendar_invite_sent_at.
      const approvedLessonIds = insertedLessons
        .filter((lesson) => lesson.status === "approved")
        .map((lesson) => lesson.id);
      if (approvedLessonIds.length > 0) {
        await tx
          .update(lessons)
          .set({
            calendarSequence: sql`${lessons.calendarSequence} + 1` as unknown as number,
            calendarInviteSentAt: now,
          })
          .where(inArray(lessons.id, approvedLessonIds));
      }

      const recipientRows = await tx
        .select({ profileId: householdMembers.profileId })
        .from(householdMembers)
        .where(
          and(
            eq(householdMembers.householdId, householdId),
            inArray(householdMembers.role, ["owner", "manager"]),
          ),
        );
      const recipientProfileIds = recipientRows.map((row) => row.profileId);

      // Build the batch-wide and per-lesson swimmer name maps in one join.
      // batchFirstNames (deduped union) feeds the email intro + ICS summary;
      // perLessonFirstNames feeds the per-lesson list in the summary email.
      const batchSwimmerIds = collectBatchSwimmerIds(body);
      const swimmerNameRows = await tx
        .select({ id: swimmers.id, firstName: swimmers.firstName })
        .from(swimmers)
        .where(inArray(swimmers.id, batchSwimmerIds))
        .orderBy(swimmers.firstName);
      const firstNameById = new Map(
        swimmerNameRows.map((row) => [row.id, row.firstName] as const),
      );
      const swimmerFirstNames = swimmerNameRows.map((row) => row.firstName);
      // Key per-lesson first names by the generated lesson id so the
      // payload mapping and email render can look them up without relying
      // on insertedLessons preserving picksAsc order.
      const firstNamesByLessonId = new Map(
        picksWithIds.map(
          (pick) =>
            [
              pick.id,
              pick.swimmerIds
                .map((id) => firstNameById.get(id))
                .filter((name): name is string => name !== undefined)
                .sort((a, b) => a.localeCompare(b)),
            ] as const,
        ),
      );

      const locationRows = await tx
        .select({
          id: lessonLocations.id,
          name: lessonLocations.name,
          address: lessonLocations.address,
          city: lessonLocations.city,
          state: lessonLocations.state,
          zip: lessonLocations.zip,
          householdId: lessonLocations.householdId,
        })
        .from(lessonLocations)
        .where(eq(lessonLocations.id, body.locationId))
        .limit(1);
      const location = locationRows[0]!;

      const batchPayload = {
        batchId: batch.id,
        mode: body.mode,
        ...(body.mode === "weekly"
          ? {
              weekly: {
                pattern: body.pattern,
                startDate: body.startDate,
                weeks: body.weeks,
              },
            }
          : {}),
        location: {
          id: location.id,
          name: location.name,
          address: location.address,
          city: location.city,
          state: location.state,
          zip: location.zip,
          isHomePool: location.householdId !== null,
        },
        swimmerFirstNames,
        // Each lesson entry snapshots the pre-bump calendar_sequence
        // straight off the row INSERTed above. `insertedLessons` was
        // captured BEFORE the UPDATE that bumped approved rows to +1, so
        // `lesson.calendarSequence` is 0 here for every row — the SEQUENCE:
        // value the first REQUEST / the first invite should ship.
        // batch_approved reuses the same pattern: read each row's current
        // calendar_sequence, snapshot it into the outbox payload, then bump
        // the row.
        lessons: insertedLessons.map((lesson) => ({
          lessonId: lesson.id,
          startsAtUtc: lesson.startsAt.toISOString(),
          durationMinutes: lesson.durationMinutes,
          status: lesson.status,
          calendarSequence: lesson.calendarSequence,
          swimmerFirstNames: firstNamesByLessonId.get(lesson.id) ?? [],
        })),
      };

      const outboxInsert = await tx
        .insert(lessonEmailOutbox)
        .values({
          batchId: batch.id,
          lessonId: null,
          event: "batch_booked",
          sequence: 0,
          recipientProfileIds,
          icsMethod: null,
          icsSequence: null,
          payload: batchPayload,
        })
        .returning({ id: lessonEmailOutbox.id });
      const outboxId = outboxInsert[0]!.id;

      // Audit payload omits per-lesson startsAt / durationMinutes so a
      // minor's scheduling data does not sit in household_audit_log for
      // the 30-day retention window (accounts.md). Lesson ids are enough
      // to reconstruct the batch via the lessons table when truly needed;
      // the ids themselves are not kids'-data under accounts.md.
      await tx.insert(householdAuditLog).values({
        householdId,
        actorId: profileId,
        action: "lesson_batch_booked",
        payload: {
          batchId: batch.id,
          mode: body.mode,
          locationId: body.locationId,
          swimmerIds: batchSwimmerIds,
          lessonIds: insertedLessons.map((lesson) => lesson.id),
          lessonCount: insertedLessons.length,
          ...(body.mode === "weekly"
            ? {
                weekly: {
                  pattern: body.pattern,
                  startDate: body.startDate,
                  weeks: body.weeks,
                },
              }
            : {}),
        },
      });

      // Coach alert row (ADR 031). Inside the same tx so a rollback
      // includes the notification. The send fires in a post-commit
      // microtask at the route layer.
      const confirmedCountInTx = insertedLessons.filter((lesson) => lesson.status === "approved").length;
      const pendingCountInTx = insertedLessons.filter((lesson) => lesson.status === "pending").length;
      const coachNotificationId = await notifyBatchBookingCreated(tx, batch.id, {
        confirmedCount: confirmedCountInTx,
        pendingCount: pendingCountInTx,
      });

      return {
        batch,
        lessons: insertedLessons,
        outboxId,
        coachNotificationId,
      };
    });
    return { kind: "ok", ...result };
  } catch (err) {
    if (err instanceof BatchPicksConflictError) {
      return { kind: "picks_conflict", conflicts: err.conflicts };
    }
    if (err instanceof BatchInsufficientBalanceError) {
      return {
        kind: "insufficient_balance",
        balanceCents: err.balanceCents,
        totalPriceCents: err.totalPriceCents,
      };
    }
    throw err;
  }
}
