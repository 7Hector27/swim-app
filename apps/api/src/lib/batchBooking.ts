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
  CoachBatchConfirmedPoolMove,
  CoachBatchPreviewBody,
  CoachBatchPreviewPick,
  CoachBatchSubmitBody,
  CoachChargeType,
} from "@swim-app/shared";
import {
  BATCH_LESSON_MAX,
  BATCH_LESSON_MIN,
  StoredWeeklyPatternSchema,
  type StoredWeeklyPattern,
  isAfterBookingWindow,
  billableSwimmerCount,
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
  households,
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  poolDriveTimes,
  swimmers,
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
import { buildCalendarTokenForLessons } from "./calendarToken";
import { isUnapprovedHomePool } from "./homePoolApproval";
import { arePoolsStillBookable, lockHomePoolsForBooking } from "./homePoolLessons";
import { needsApproval, notifyBatchBookingCreated } from "./lessonApproval";
import { applyLedgerEntry, getHouseholdBalance } from "../services/balance";
import { areSwimmersStillActive, isActiveSwimmer } from "../db/queries";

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

// A home pool was deleted, hidden or moved between the first check and the booking.
export class BatchPoolUnavailableError extends Error {
  constructor() {
    super("pool_unavailable");
    this.name = "BatchPoolUnavailableError";
  }
}

// A swimmer was removed between the request's first check and the booking.
export class BatchSwimmerRemovedError extends Error {
  constructor() {
    super("swimmer_removed");
    this.name = "BatchSwimmerRemovedError";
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
  driveTimes: {
    fromLocationId: string;
    toLocationId: string;
    minutes: number;
    source: "google" | "manual";
  }[];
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
  chosenLocationId: string,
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

  // Coach batch pool fallback (ADR 040 constrained): when the chosen pool
  // is closed on this date the coach preview substitutes the household's
  // shared default for this one pick. Availability, travel buffer, and
  // conflict checks all run against the RESOLVED pool, not the batch-wide
  // chosen one — otherwise a pick could be booked into a pool that itself
  // has a conflict at that time. Parent batches don't set resolvedLocationId
  // so this always falls back to chosenLocationId.
  const locationId = candidate.resolvedLocationId ?? chosenLocationId;
  const laDate = getDateInLA(candidate.startsAt);
  // Fold every other candidate in as an "existing lesson" at ITS OWN length
  // and at ITS OWN resolved location, so overlap + travel buffer checks
  // respect per-pick duration AND per-pick pool fallback. Two picks that
  // landed on different resolved pools cannot buffer-conflict with each
  // other but can travel-buffer with any OTHER lesson at the resolved pool.
  const otherFoldIn = allCandidates
    .filter((other) => other.index !== candidate.index)
    .map((other) => ({
      startsAt: other.startsAt,
      durationMinutes: other.durationMinutes,
      locationId: other.resolvedLocationId ?? chosenLocationId,
    }));
  const slotParams = {
    date: laDate,
    durationMinutes: candidate.durationMinutes,
    locationId,
    existingLessons: [...ctx.dbLessons, ...otherFoldIn],
    blockedTimes: ctx.blocked,
    poolClosures: selectClosuresForLocation(ctx.closures, locationId),
    yearlyClosures: selectYearlyClosuresForLocation(ctx.yearlyClosures, locationId),
    driveTimes: ctx.driveTimes,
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
  chosenLocationId: string,
  ctx: BatchContext,
  opts: ClassifyOptions = {},
): { startsAt: string }[] {
  const skipMinAdvance = opts.skipMinAdvance === true;
  // Mirror classifyBatchPick — suggestions must be in the same resolved
  // pool the pick would land in, otherwise a suggested alternate time
  // could itself be blocked at the fallback pool.
  const locationId = candidate.resolvedLocationId ?? chosenLocationId;
  const laDate = getDateInLA(candidate.startsAt);
  const otherFoldIn = allCandidates
    .filter((other) => other.index !== candidate.index)
    .map((other) => ({
      startsAt: other.startsAt,
      durationMinutes: other.durationMinutes,
      locationId: other.resolvedLocationId ?? chosenLocationId,
    }));
  const slotParams = {
    date: laDate,
    durationMinutes: candidate.durationMinutes,
    locationId,
    existingLessons: [...ctx.dbLessons, ...otherFoldIn],
    blockedTimes: ctx.blocked,
    poolClosures: selectClosuresForLocation(ctx.closures, locationId),
    yearlyClosures: selectYearlyClosuresForLocation(ctx.yearlyClosures, locationId),
    driveTimes: ctx.driveTimes,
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
  // Birth dates let the parent route check its age rule without a second read.
  | { ok: true; birthDateById: Map<string, string> }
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
    .select({
      id: swimmers.id,
      householdId: swimmers.householdId,
      birthDate: swimmers.birthDate,
    })
    .from(swimmers)
    .where(and(isActiveSwimmer, inArray(swimmers.id, batchSwimmerIds)));
  if (swimmerRows.length !== batchSwimmerIds.length) {
    return { ok: false, status: 422, error: "swimmer_removed" };
  }
  if (swimmerRows.some((swimmer) => swimmer.householdId !== householdId)) {
    return { ok: false, status: 422, error: "All swimmers must belong to your household" };
  }
  const locationRows = await db
    .select({
      id: lessonLocations.id,
      householdId: lessonLocations.householdId,
      approvalStatus: lessonLocations.approvalStatus,
    })
    .from(lessonLocations)
    .where(and(eq(lessonLocations.id, body.locationId), eq(lessonLocations.isActive, true)))
    .limit(1);
  const location = locationRows[0];
  if (!location) {
    return { ok: false, status: 422, error: "pool_unavailable" };
  }
  if (location.householdId !== null && location.householdId !== householdId) {
    return { ok: false, status: 403, error: "not_your_home_pool" };
  }
  if (isUnapprovedHomePool(location)) {
    return { ok: false, status: 422, error: "home_pool_not_approved" };
  }
  return {
    ok: true,
    birthDateById: new Map(swimmerRows.map((swimmer) => [swimmer.id, swimmer.birthDate])),
  };
}

// ── Coach batch types ─────────────────────────────────────────────────────

// Called once per expanded candidate at preview + submit time. Coach routes
// build a closure over the household's pools + closures and plug it into
// previewCoachBatch / submitBatch. Returns the pool this pick should land
// in and a flag the Review sheet uses to render "Pool: X → Y".
//
// Parent batches don't pass a resolver; every pick stays on body.locationId.
export type PoolResolver = (args: {
  startsAt: Date;
  chosenLocationId: string;
}) => { locationId: string; moved: boolean };

export interface CoachBatchSubmitOptions {
  chargeType: CoachChargeType;
  resolvePickLocation: PoolResolver;
  // Client-echoed per-pick pool decisions from preview. Submit re-runs the
  // resolver and verifies the current result matches these entries; a drift
  // (closure created between preview and submit, shared pool hidden, home-
  // pool default changed) rolls the batch back as a picks_conflict so the
  // coach sees the preview again.
  confirmedPoolMoves: readonly CoachBatchConfirmedPoolMove[];
  // Snapshotted into the batch_booked outbox payload so the email subject
  // + body show "Jason scheduled 5 lessons" without a hardcoded name.
  coachFirstName: string | null;
}

// ── Preview ────────────────────────────────────────────────────────────────

function expandBatchCandidates(body: BatchPreviewBody | BatchSubmitBody): Candidate[] {
  if (body.mode === "manual") {
    return body.picks.map((pick, index) => ({
      index,
      startsAt: new Date(pick.startsAt),
      durationMinutes: pick.durationMinutes,
      swimmerIds: pick.swimmerIds,
    }));
  }
  return expandWeeklyCandidates({
    pattern: body.pattern,
    startDate: body.startDate,
    weeks: body.weeks,
  });
}

// The lessons this body would really book: weekly skips and moved times applied.
// A preview body has neither, so it comes back fully expanded.
export function resolveFinalCandidates(body: BatchPreviewBody | BatchSubmitBody): Candidate[] {
  const expanded = expandBatchCandidates(body);
  if (body.mode === "manual" || !("skips" in body)) return expanded;
  return applyWeeklyOverridesAndSkips(expanded, body.overrides, body.skips);
}

async function loadPaysOneKidRate(
  householdId: string,
  executor: Pick<typeof db, "select"> = db,
): Promise<boolean> {
  const householdRows = await executor
    .select({ alwaysChargeOneKidRate: households.alwaysChargeOneKidRate })
    .from(households)
    .where(eq(households.id, householdId))
    .limit(1);
  return householdRows[0]?.alwaysChargeOneKidRate ?? false;
}

function candidatePriceCents(candidate: Candidate, paysOneKidRate: boolean): number {
  return priceForLesson(
    candidate.durationMinutes,
    billableSwimmerCount(candidate.swimmerIds.length, paysOneKidRate),
  );
}

async function loadBatchCtx(nowUtc: Date): Promise<BatchContext | null> {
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
    db.select().from(poolDriveTimes),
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
  if (!config) return null;
  return {
    config,
    seasons: seasonRows.map(mapSeasonRow),
    overrides: overrideRows.map(mapOverrideRow),
    blocked: blockedRows.map((row) => ({ startsAt: row.startsAt, endsAt: row.endsAt, locationId: row.locationId })),
    closures: closureRows,
    yearlyClosures: yearlyClosureRows,
    driveTimes: bufferRows.map((row) => ({
      fromLocationId: row.fromLocationId,
      toLocationId: row.toLocationId,
      minutes: row.minutes,
      source: row.source,
    })),
    dbLessons: existingLessonRows.map((row) => ({
      startsAt: row.startsAt,
      durationMinutes: row.durationMinutes,
      locationId: row.locationId,
    })),
    nowUtc,
  };
}

function buildPreviewPick(
  candidate: Candidate,
  allCandidates: Candidate[],
  chosenLocationId: string,
  ctx: BatchContext,
  opts: ClassifyOptions,
): BatchPreviewPick {
  const classified = classifyBatchPick(candidate, allCandidates, chosenLocationId, ctx, opts);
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
    const suggestions = suggestionsForPick(candidate, allCandidates, chosenLocationId, ctx, opts);
    if (suggestions.length > 0) base.suggestions = suggestions;
  }
  return base;
}

export interface PreviewBatchArgs {
  body: BatchPreviewBody;
  householdId: string;
  nowUtc: Date;
}

export type PreviewBatchResult =
  | { kind: "ok"; needsApproval: boolean; picks: BatchPreviewPick[] }
  | { kind: "no_config" };

export async function previewBatch(args: PreviewBatchArgs): Promise<PreviewBatchResult> {
  const { body, householdId, nowUtc } = args;
  const ctx = await loadBatchCtx(nowUtc);
  if (!ctx) return { kind: "no_config" };
  const candidates = expandBatchCandidates(body);
  const approvalRequired = await needsApproval(householdId, body.locationId, db);
  const picks = candidates.map((candidate) =>
    buildPreviewPick(candidate, candidates, body.locationId, ctx, {}),
  );
  return { kind: "ok", needsApproval: approvalRequired, picks };
}

// Coach preview: resolves per-pick pool (shared-pool fallback when the
// chosen pool is closed on a given date), runs classification against the
// resolved pool, computes per-pick price + total, loads the household's
// balance so the Review sheet can show the running total and flip to
// "Book as free" when it would overshoot.
export interface PreviewCoachBatchArgs {
  body: CoachBatchPreviewBody;
  householdId: string;
  nowUtc: Date;
  resolvePickLocation: PoolResolver;
}

export type PreviewCoachBatchResult =
  | {
      kind: "ok";
      picks: CoachBatchPreviewPick[];
      totalCents: number;
      balanceCents: number;
      insufficientBalance: boolean;
      shortfallCents?: number;
    }
  | { kind: "no_config" };

export async function previewCoachBatch(
  args: PreviewCoachBatchArgs,
): Promise<PreviewCoachBatchResult> {
  const { body, householdId, nowUtc, resolvePickLocation } = args;
  const [ctx, paysOneKidRate] = await Promise.all([
    loadBatchCtx(nowUtc),
    loadPaysOneKidRate(householdId),
  ]);
  if (!ctx) return { kind: "no_config" };

  const candidates = expandBatchCandidates(body);
  // Annotate each candidate with its resolved pool BEFORE classification so
  // availability / travel-buffer / conflict checks run against the pool
  // the lesson would actually land in (the whole point of task 4).
  for (const candidate of candidates) {
    const resolved = resolvePickLocation({
      startsAt: candidate.startsAt,
      chosenLocationId: body.locationId,
    });
    candidate.resolvedLocationId = resolved.locationId;
    candidate.poolMoved = resolved.moved;
  }

  const picks: CoachBatchPreviewPick[] = candidates.map((candidate) => {
    const base = buildPreviewPick(candidate, candidates, body.locationId, ctx, {
      skipMinAdvance: true,
    });
    return {
      ...base,
      resolvedLocationId: candidate.resolvedLocationId ?? body.locationId,
      poolMoved: candidate.poolMoved === true,
      priceCents: candidatePriceCents(candidate, paysOneKidRate),
    };
  });

  const totalCents = picks.reduce((sum, pick) => sum + pick.priceCents, 0);
  const balanceCents = await getHouseholdBalance(householdId, db);
  const insufficientBalance = body.chargeType === "balance" && balanceCents < totalCents;
  const result: PreviewCoachBatchResult = {
    kind: "ok",
    picks,
    totalCents,
    balanceCents,
    insufficientBalance,
  };
  if (insufficientBalance) {
    result.shortfallCents = totalCents - balanceCents;
  }
  return result;
}

// ── Submit ─────────────────────────────────────────────────────────────────

export interface SubmitBatchArgs {
  body: BatchSubmitBody | CoachBatchSubmitBody;
  householdId: string;
  profileId: string;
  nowUtc: Date;
  // Default false (parent). Coach sets true to bypass the 16-hour notice.
  skipMinAdvance?: boolean;
  // Present only on the coach path. Enables pool-fallback annotation,
  // chargeType=free, auto-approval, and coach-attributed email payload.
  coach?: CoachBatchSubmitOptions;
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
  | { kind: "pool_unavailable" }
  | { kind: "swimmer_removed" }
  | { kind: "picks_conflict"; conflicts: BatchConflictPick[] }
  | { kind: "insufficient_balance"; balanceCents: number; totalPriceCents: number };

export async function submitBatch(args: SubmitBatchArgs): Promise<SubmitBatchResult> {
  const { body, householdId, profileId, nowUtc, coach } = args;
  const skipMinAdvance = args.skipMinAdvance === true;

  // Compute final picks after applying weekly skips + overrides.
  const finalPicks = resolveFinalCandidates(body);

  if (finalPicks.length < BATCH_LESSON_MIN) {
    return { kind: "picks_underflow" };
  }
  if (finalPicks.length > BATCH_LESSON_MAX) {
    return { kind: "picks_overflow" };
  }

  // Coach batch: annotate each candidate with its resolved pool, then
  // verify the client's echoed decisions from preview still match. A drift
  // (closure appeared between preview and submit, shared pool hidden)
  // bounces back a picks_conflict so the coach can re-preview before any
  // write happens. Parent batches skip this entirely (coach is undefined).
  if (coach) {
    for (const pick of finalPicks) {
      const resolved = coach.resolvePickLocation({
        startsAt: pick.startsAt,
        chosenLocationId: body.locationId,
      });
      pick.resolvedLocationId = resolved.locationId;
      pick.poolMoved = resolved.moved;
    }
    const confirmedByIndex = new Map<number, string>(
      coach.confirmedPoolMoves.map((entry) => [entry.pickIndex, entry.resolvedLocationId]),
    );
    const driftConflicts: BatchConflictPick[] = [];
    for (const pick of finalPicks) {
      const serverLoc = pick.resolvedLocationId ?? body.locationId;
      const clientLoc = confirmedByIndex.get(pick.index) ?? body.locationId;
      if (serverLoc !== clientLoc) {
        driftConflicts.push({
          index: pick.index,
          startsAt: pick.startsAt.toISOString(),
          state: "pool_closed",
          reason: "pool_resolution_drift",
        });
      }
    }
    if (driftConflicts.length > 0) {
      return { kind: "picks_conflict", conflicts: driftConflicts };
    }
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
      await lockHomePoolsForBooking(tx, householdId);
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
      const pickLocationIds = finalPicks.map((pick) => pick.resolvedLocationId ?? body.locationId);
      if (!(await arePoolsStillBookable(tx, pickLocationIds, householdId))) {
        throw new BatchPoolUnavailableError();
      }
      if (!(await areSwimmersStillActive(tx, collectBatchSwimmerIds(body), householdId))) {
        throw new BatchSwimmerRemovedError();
      }

      const [blockedRows, bufferRows, existingLessonRows, closureRows, yearlyClosureRows] = await Promise.all([
        tx.select().from(blockedTimes),
        tx.select().from(poolDriveTimes),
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
        driveTimes: bufferRows.map((row) => ({
          fromLocationId: row.fromLocationId,
          toLocationId: row.toLocationId,
          minutes: row.minutes,
          source: row.source,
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
      // ledger history keeps refunds per-lesson-scoped). Coach batches on
      // chargeType="free" skip the balance check entirely — each lesson
      // gets a `free_lesson` marker (amount 0) instead of a lesson_charge
      // in the ledger loop below, so there's nothing to overdraw.
      // Read once, so the total and every lesson's charge use the same rate even
      // if a coach changes it while this runs (ADR 043).
      const paysOneKidRate = await loadPaysOneKidRate(householdId, tx);
      const totalPriceCents = picksAsc.reduce(
        (sum, pick) => sum + candidatePriceCents(pick, paysOneKidRate),
        0,
      );
      const chargesBalance = coach ? coach.chargeType === "balance" : true;
      if (chargesBalance) {
        const balanceCents = await getHouseholdBalance(householdId, tx);
        if (balanceCents < totalPriceCents) {
          // Same mechanic as BatchPicksConflictError — exception rolls
          // the whole thing back, the outer catch maps to 422.
          throw new BatchInsufficientBalanceError(balanceCents, totalPriceCents);
        }
      }

      // Coach batches skip the approval gate — Jason's bookings go in as
      // approved and ship the family a confirmation email directly (ADR
      // 029). Parent batches still consult needsApproval to decide
      // per-pool whether the family has enough trust history.
      const approvalRequired = coach
        ? false
        : await needsApproval(householdId, body.locationId, tx);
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
            // Per-pick location: when the coach-batch resolver swapped a
            // closed-pool pick to the household's shared default, the
            // lesson row is written at the resolved pool. Parent batches
            // and coach batches without a swap fall back to body.locationId.
            locationId: pick.resolvedLocationId ?? body.locationId,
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
              : coach
                ? { approvedAt: now, approvedBy: profileId }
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
      //
      // Coach chargeType="free" writes `free_lesson` markers (amount 0) in
      // the same shape so a later cancel's refundLessonCharge no-ops and
      // the audit trail still shows an actor + lessonId + batch.
      for (const pick of picksWithIds) {
        if (coach && coach.chargeType === "free") {
          await applyLedgerEntry(tx, {
            entryType: "free_lesson",
            householdId,
            actorId: profileId,
            lessonId: pick.id,
          });
        } else {
          await applyLedgerEntry(tx, {
            entryType: "lesson_charge",
            householdId,
            actorId: profileId,
            lessonId: pick.id,
            amountCents: -candidatePriceCents(pick, paysOneKidRate),
          });
        }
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
        // Coach-attribution fields (ADR 029 for single, same shape here).
        // Parent batches leave these null; the renderer uses them to pick
        // "Jason scheduled 5 lessons for you" vs "Your 5 lessons are
        // booked" copy and to render the coach's name without hardcoding.
        initiatedBy: (coach ? "coach" : "parent") as "parent" | "coach",
        coachFirstName: coach?.coachFirstName ?? null,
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
        // Signed-token URL for "Add all to calendar" button in the email.
        // Covers only the approved lessons; null when every lesson is
        // still pending Jason.
        calendarToken: buildCalendarTokenForLessons(
          insertedLessons
            .filter((lesson) => lesson.status === "approved")
            .map((lesson) => ({ id: lesson.id, startsAt: lesson.startsAt })),
        ),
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
          ...(coach
            ? {
                initiatedByCoach: true,
                chargeType: coach.chargeType,
                // Per-lesson locations so the audit trail captures any
                // pool-fallback swaps for coach batches. For parent
                // batches every lesson shares body.locationId so the
                // top-level `locationId` is enough.
                perLessonLocations: insertedLessons.map((lesson) => ({
                  lessonId: lesson.id,
                  locationId: lesson.locationId,
                })),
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
    if (err instanceof BatchPoolUnavailableError) {
      return { kind: "pool_unavailable" };
    }
    if (err instanceof BatchSwimmerRemovedError) {
      return { kind: "swimmer_removed" };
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
