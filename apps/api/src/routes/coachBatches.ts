import { Router } from "express";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type {
  BatchCancelRemainingResponse,
  CoachBatchDeclineResponse,
  CoachBatchDetail,
  CoachBatchLesson,
  CoachBatchPreviewBody,
  CoachBatchPreviewResponse,
  CoachBatchSubmitBody,
  DeclineLessonBody,
  LessonDurationMinutes,
  LessonSwimmer,
  ResolvableClosure,
  ResolvablePool,
  ResolvableYearlyClosure,
} from "@swim-app/shared";
import {
  CoachBatchPreviewBodySchema,
  CoachBatchSubmitBodySchema,
  DeclineLessonBodySchema,
  closureCoversDate,
  resolveDefaultPool,
  yearlyClosureCoversDate,
} from "@swim-app/shared";
import { z } from "zod";
import { db } from "../db/client";
import { requireLiveLocationId } from "../db/liveLesson";
import {
  bookingBatches,
  householdMembers,
  households,
  lessonLocations,
  lessonSwimmers,
  lessons,
  profiles,
  swimmers,
} from "../db/schema";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import {
  assertBatchHouseholdAndSwimmers,
  previewCoachBatch,
  submitBatch,
  type PoolResolver,
} from "../lib/batchBooking";
import {
  fetchPoolClosures,
  fetchPoolClosuresYearly,
} from "../lib/availabilityQueries";
import { getDateInLA } from "../lib/slots";
import { nowUtc as getNowUtc } from "../lib/clock";
import {
  cancelRemainingBatchLessons,
  declinePendingBatchLessons,
  isCancelableLesson,
} from "../lib/coachBatchClose";
import { getHouseholdBalance, getLessonOutstandingChargeCents } from "../services/balance";
import { syncLessonToGoogle } from "../services/googleCalendarSync";
import { sendLessonEmailOutboxRow } from "../services/emails/sender";
import { notifyLessonDeclined, queueCoachNotificationSend } from "../lib/lessonApproval";

export const coachBatchesRouter = Router();

const BatchIdParamsSchema = z.object({ id: z.string().uuid() });

// ── GET /coach/batches/:id ───────────────────────────────────────────────────

coachBatchesRouter.get(
  "/batches/:id",
  validate({ params: BatchIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };

    const batchRows = await db
      .select({
        id: bookingBatches.id,
        mode: bookingBatches.mode,
        householdId: bookingBatches.householdId,
        createdBy: bookingBatches.createdBy,
        createdAt: bookingBatches.createdAt,
        householdName: households.name,
        createdByName: profiles.fullName,
      })
      .from(bookingBatches)
      .innerJoin(households, eq(bookingBatches.householdId, households.id))
      .leftJoin(profiles, eq(bookingBatches.createdBy, profiles.id))
      .where(eq(bookingBatches.id, id))
      .limit(1);

    const batchRow = batchRows[0];
    if (!batchRow) {
      res.status(404).json({ error: "Batch not found" });
      return;
    }

    // Household name fallback: owner first, then oldest member by joined_at,
    // with profile_id as a final tiebreaker so two members who joined in the
    // same transaction still resolve deterministically. Only used when
    // households.name itself is empty.
    let householdName: string | null = batchRow.householdName;
    if (!householdName) {
      const memberRows = await db
        .select({ fullName: profiles.fullName })
        .from(householdMembers)
        .innerJoin(profiles, eq(householdMembers.profileId, profiles.id))
        .where(eq(householdMembers.householdId, batchRow.householdId))
        .orderBy(
          sql`CASE WHEN ${householdMembers.role} = 'owner' THEN 0 ELSE 1 END`,
          asc(householdMembers.joinedAt),
          asc(householdMembers.profileId),
        )
        .limit(1);
      householdName = memberRows[0]?.fullName ?? null;
    }

    // Fetch lessons + their swimmers in a single pair of queries (no N+1).
    const lessonRows = await db
      .select({
        id: lessons.id,
        startsAt: lessons.startsAt,
        durationMinutes: lessons.durationMinutes,
        type: lessons.type,
        status: lessons.status,
        locationId: lessons.locationId,
        locationName: lessonLocations.name,
      })
      .from(lessons)
      .innerJoin(lessonLocations, eq(lessons.locationId, lessonLocations.id))
      .where(eq(lessons.batchId, id))
      .orderBy(asc(lessons.startsAt));

    // Batches are capped at 20 lessons (ADR 030), so one ledger read per
    // lesson is fine. Scoped to the batch's household.
    const [ownerRows, balanceCents, chargeEntries] = await Promise.all([
      db
        .select({ fullName: profiles.fullName })
        .from(householdMembers)
        .innerJoin(profiles, eq(householdMembers.profileId, profiles.id))
        .where(
          and(
            eq(householdMembers.householdId, batchRow.householdId),
            eq(householdMembers.role, "owner"),
            isNull(profiles.disabledAt),
          ),
        )
        .orderBy(asc(householdMembers.joinedAt), asc(householdMembers.profileId))
        .limit(1),
      getHouseholdBalance(batchRow.householdId),
      Promise.all(
        lessonRows.map(
          async (row) =>
            [row.id, await getLessonOutstandingChargeCents(row.id, batchRow.householdId)] as const,
        ),
      ),
    ]);
    const chargeByLesson = new Map(chargeEntries);

    const swimmersByLesson = new Map<string, LessonSwimmer[]>();
    if (lessonRows.length > 0) {
      const swimmerRows = await db
        .select({
          lessonId: lessonSwimmers.lessonId,
          swimmerId: lessonSwimmers.swimmerId,
          firstName: swimmers.firstName,
          lastName: swimmers.lastName,
        })
        .from(lessonSwimmers)
        .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
        .where(
          inArray(
            lessonSwimmers.lessonId,
            lessonRows.map((row) => row.id),
          ),
        );
      for (const row of swimmerRows) {
        const entry = swimmersByLesson.get(row.lessonId) ?? [];
        entry.push({
          swimmerId: row.swimmerId,
          firstName: row.firstName,
          lastName: row.lastName,
        });
        swimmersByLesson.set(row.lessonId, entry);
      }
    }

    // INNER JOIN on lessons.locationId = lessonLocations.id guarantees
    // locationId is non-null at runtime; the schema type widens per ADR 034.
    const batchLessons: CoachBatchLesson[] = lessonRows.map(requireLiveLocationId).map((row) => ({
      id: row.id,
      startsAt: row.startsAt.toISOString(),
      durationMinutes: row.durationMinutes as LessonDurationMinutes,
      type: row.type,
      status: row.status,
      locationId: row.locationId,
      locationName: row.locationName,
      swimmers: swimmersByLesson.get(row.id) ?? [],
      chargeAmountCents: chargeByLesson.get(row.id) ?? null,
    }));

    const nowUtc = getNowUtc();
    const cancelableLessons = lessonRows.filter((row) => isCancelableLesson(row, nowUtc));

    const body: CoachBatchDetail = {
      id: batchRow.id,
      mode: batchRow.mode as "manual" | "weekly",
      householdId: batchRow.householdId,
      householdName,
      ownerFullName: ownerRows[0]?.fullName ?? null,
      balanceCents,
      createdByName: batchRow.createdByName ?? null,
      createdAt: batchRow.createdAt.toISOString(),
      lessons: batchLessons,
      cancelRemaining: {
        lessonCount: cancelableLessons.length,
        refundCents: cancelableLessons.reduce(
          (total, row) => total + (chargeByLesson.get(row.id) ?? 0),
          0,
        ),
      },
    };

    res.json(body);
  }),
);

// ── DELETE /coach/batches/:id/remaining ──────────────────────────────────────
// Coach twin of the parent DELETE /lessons/batch/:batchId/remaining: cancels
// every upcoming pending or approved lesson in the batch, refunds each charge,
// and sends the family one batch_canceled email.

coachBatchesRouter.delete(
  "/batches/:id/remaining",
  validate({ params: BatchIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };

    const result = await cancelRemainingBatchLessons({
      batchId: id,
      coachProfileId: req.profile.id,
      nowUtc: getNowUtc(),
    });

    if (result.kind === "not_found") {
      res.status(404).json({ error: "Batch not found" });
      return;
    }
    if (result.kind === "none") {
      res.status(409).json({ error: "no_remaining_lessons" });
      return;
    }

    for (const lessonId of result.lessonIds) {
      queueMicrotask(() => {
        void syncLessonToGoogle(lessonId);
      });
    }
    queueMicrotask(() => {
      void sendLessonEmailOutboxRow(result.outboxId);
    });

    const body: BatchCancelRemainingResponse = {
      batchId: id,
      canceledLessonIds: result.lessonIds,
      canceledCount: result.lessonIds.length,
      totalRefundAmountCents: result.totalRefundAmountCents,
      newBalanceCents: result.newBalanceCents,
    };
    res.json(body);
  }),
);

// ── PATCH /coach/batches/:id/decline-pending ─────────────────────────────────
// Declines every pending lesson in the batch, refunds each charge, and sends
// the family one email. The single-lesson decline emails per lesson.

coachBatchesRouter.patch(
  "/batches/:id/decline-pending",
  validate({ params: BatchIdParamsSchema, body: DeclineLessonBodySchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const { reason } = req.body as DeclineLessonBody;

    const result = await declinePendingBatchLessons(
      { batchId: id, coachProfileId: req.profile.id, nowUtc: getNowUtc() },
      reason ?? null,
    );

    if (result.kind === "not_found") {
      res.status(404).json({ error: "Batch not found" });
      return;
    }
    if (result.kind === "none") {
      res.status(409).json({ error: "no_pending_lessons" });
      return;
    }

    for (const lessonId of result.lessonIds) {
      notifyLessonDeclined(lessonId);
      queueMicrotask(() => {
        void syncLessonToGoogle(lessonId);
      });
    }
    queueMicrotask(() => {
      void sendLessonEmailOutboxRow(result.outboxId);
    });

    const body: CoachBatchDeclineResponse = {
      batchId: id,
      declinedLessonIds: result.lessonIds,
      declinedCount: result.lessonIds.length,
      totalRefundAmountCents: result.totalRefundAmountCents,
      newBalanceCents: result.newBalanceCents,
    };
    res.json(body);
  }),
);

// ── Coach batch booking (preview + submit) ────────────────────────────────

// Loads every pool reachable by this household: shared pools (household_id
// IS NULL) and the household's own home pools. The resolver closes over
// this list so it can decide (chosen pool closed on date) → swap, and
// pick the right shared default. Home pools never participate in the
// swap — the resolver short-circuits to the chosen pool for them.
async function loadHouseholdPoolsForResolver(householdId: string) {
  const pools = await db
    .select({
      id: lessonLocations.id,
      isActive: lessonLocations.isActive,
      householdId: lessonLocations.householdId,
      isDefaultHomePool: lessonLocations.isDefaultHomePool,
      priority: lessonLocations.priority,
      createdAt: lessonLocations.createdAt,
    })
    .from(lessonLocations)
    .where(
      or(
        isNull(lessonLocations.householdId),
        eq(lessonLocations.householdId, householdId),
      ),
    );
  return pools;
}

interface BuildResolverArgs {
  householdId: string;
  pools: Awaited<ReturnType<typeof loadHouseholdPoolsForResolver>>;
  closures: Awaited<ReturnType<typeof fetchPoolClosures>>;
  yearlyClosures: Awaited<ReturnType<typeof fetchPoolClosuresYearly>>;
}

function buildPoolResolver(args: BuildResolverArgs): PoolResolver {
  const { pools, closures, yearlyClosures } = args;
  const resolvable: ResolvablePool[] = pools.map((pool) => ({
    id: pool.id,
    isActive: pool.isActive,
    isHomePool: pool.householdId !== null,
    isDefaultHomePool: pool.isDefaultHomePool,
    priority: pool.priority,
    createdAt: pool.createdAt.toISOString(),
  }));
  const oneOff: ResolvableClosure[] = closures.map((row) => ({
    locationId: row.locationId,
    startDate: row.startDate,
    endDate: row.endDate,
  }));
  const yearly: ResolvableYearlyClosure[] = yearlyClosures.map((row) => ({
    locationId: row.locationId,
    startMonth: row.startMonth,
    startDay: row.startDay,
    endMonth: row.endMonth,
    endDay: row.endDay,
  }));

  return ({ startsAt, chosenLocationId }) => {
    const chosenPool = pools.find((p) => p.id === chosenLocationId);
    if (!chosenPool) return { locationId: chosenLocationId, moved: false };
    // ADR 040 invariant: never swap a home pool. Home pools don't carry
    // closures anyway, so there's nothing to swap away from.
    if (chosenPool.householdId !== null) {
      return { locationId: chosenLocationId, moved: false };
    }
    const forDateLA = getDateInLA(startsAt);
    const chosenClosed =
      oneOff.some(
        (closure) =>
          closure.locationId === chosenLocationId && closureCoversDate(closure, forDateLA),
      ) ||
      yearly.some(
        (closure) =>
          closure.locationId === chosenLocationId &&
          yearlyClosureCoversDate(closure, forDateLA),
      );
    if (!chosenClosed) return { locationId: chosenLocationId, moved: false };
    // Resolver gets SHARED pools only (household_id IS NULL). That keeps
    // the ADR 040 invariant architecturally — the resolver cannot route a
    // closed shared pool to someone else's home pool.
    const sharedOnly = resolvable.filter((pool) => !pool.isHomePool);
    const replacementId = resolveDefaultPool({
      pools: sharedOnly,
      oneOffClosures: oneOff,
      yearlyClosures: yearly,
      forDateLA,
    });
    if (!replacementId || replacementId === chosenLocationId) {
      return { locationId: chosenLocationId, moved: false };
    }
    return { locationId: replacementId, moved: true };
  };
}

function firstNameFromProfile(fullName: string | null): string | null {
  if (!fullName) return null;
  const trimmed = fullName.trim();
  if (trimmed === "") return null;
  const firstSpace = trimmed.indexOf(" ");
  return firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace);
}

// The batch body carries an untrusted householdId (coach-chosen). Verify the
// row exists before anything else so callers get a clean 404 instead of the
// misleading "One or more swimmers not found" response the swimmer guard
// would otherwise return. Matches the pattern used by coachHomePools.ts.
async function householdExists(householdId: string): Promise<boolean> {
  const rows = await db
    .select({ id: households.id })
    .from(households)
    .where(eq(households.id, householdId))
    .limit(1);
  return rows.length > 0;
}

// ── POST /coach/batches/preview ───────────────────────────────────────────

coachBatchesRouter.post(
  "/batches/preview",
  validate({ body: CoachBatchPreviewBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as CoachBatchPreviewBody;

    if (!(await householdExists(body.householdId))) {
      res.status(404).json({ error: "Household not found" });
      return;
    }

    const guard = await assertBatchHouseholdAndSwimmers(body, body.householdId);
    if (!guard.ok) {
      res.status(guard.status).json({ error: guard.error });
      return;
    }

    const [pools, closures, yearlyClosures] = await Promise.all([
      loadHouseholdPoolsForResolver(body.householdId),
      fetchPoolClosures(),
      fetchPoolClosuresYearly(),
    ]);

    const resolvePickLocation = buildPoolResolver({
      householdId: body.householdId,
      pools,
      closures,
      yearlyClosures,
    });

    const result = await previewCoachBatch({
      body,
      householdId: body.householdId,
      nowUtc: getNowUtc(),
      resolvePickLocation,
    });
    if (result.kind === "no_config") {
      res.status(503).json({ error: "Availability config not found" });
      return;
    }

    const response: CoachBatchPreviewResponse = {
      picks: result.picks,
      totalCents: result.totalCents,
      balanceCents: result.balanceCents,
      insufficientBalance: result.insufficientBalance,
      ...(result.shortfallCents !== undefined
        ? { shortfallCents: result.shortfallCents }
        : {}),
    };
    res.json(response);
  }),
);

// ── POST /coach/batches ───────────────────────────────────────────────────

coachBatchesRouter.post(
  "/batches",
  validate({ body: CoachBatchSubmitBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as CoachBatchSubmitBody;

    if (!(await householdExists(body.householdId))) {
      res.status(404).json({ error: "Household not found" });
      return;
    }

    const guard = await assertBatchHouseholdAndSwimmers(body, body.householdId);
    if (!guard.ok) {
      res.status(guard.status).json({ error: guard.error });
      return;
    }

    const [pools, closures, yearlyClosures, coachProfileRows] = await Promise.all([
      loadHouseholdPoolsForResolver(body.householdId),
      fetchPoolClosures(),
      fetchPoolClosuresYearly(),
      db
        .select({ fullName: profiles.fullName })
        .from(profiles)
        .where(eq(profiles.id, req.profile.id))
        .limit(1),
    ]);

    const resolvePickLocation = buildPoolResolver({
      householdId: body.householdId,
      pools,
      closures,
      yearlyClosures,
    });

    const result = await submitBatch({
      body,
      householdId: body.householdId,
      profileId: req.profile.id,
      nowUtc: getNowUtc(),
      skipMinAdvance: true,
      coach: {
        chargeType: body.chargeType,
        resolvePickLocation,
        confirmedPoolMoves: body.confirmedPoolMoves,
        coachFirstName: firstNameFromProfile(coachProfileRows[0]?.fullName ?? null),
      },
    });

    if (result.kind === "no_config") {
      res.status(503).json({ error: "Availability config not found" });
      return;
    }
    if (result.kind === "picks_underflow") {
      res.status(422).json({ error: "picks_underflow" });
      return;
    }
    if (result.kind === "picks_overflow") {
      res.status(422).json({ error: "picks_overflow" });
      return;
    }
    if (result.kind === "pool_unavailable") {
      res.status(422).json({ error: "pool_unavailable" });
      return;
    }
    if (result.kind === "swimmer_removed") {
      res.status(422).json({ error: "One or more swimmers not found or archived" });
      return;
    }
    if (result.kind === "picks_conflict") {
      req.log.warn(
        {
          event: "picks_conflict",
          route: "POST /coach/batches",
          conflictCount: result.conflicts.length,
          reasons: result.conflicts.map((conflict) => conflict.reason ?? conflict.state),
        },
        "coach batch rejected on recheck",
      );
      res.status(422).json({ error: "picks_conflict", conflicts: result.conflicts });
      return;
    }
    if (result.kind === "insufficient_balance") {
      req.log.warn(
        {
          event: "insufficient_balance",
          route: "POST /coach/batches",
          balanceCents: result.balanceCents,
          totalPriceCents: result.totalPriceCents,
        },
        "coach batch rejected on balance check",
      );
      res.status(422).json({
        error: "insufficient_balance",
        balanceCents: result.balanceCents,
        priceCents: result.totalPriceCents,
        shortfallCents: result.totalPriceCents - result.balanceCents,
      });
      return;
    }

    // Coach batches submit all lessons as approved, so every lesson syncs
    // to Google Calendar (matches the parent approved-lesson flow).
    for (const lesson of result.lessons) {
      queueMicrotask(() => {
        void syncLessonToGoogle(lesson.id);
      });
    }
    queueMicrotask(() => {
      void sendLessonEmailOutboxRow(result.outboxId);
    });
    queueCoachNotificationSend(result.coachNotificationId);

    res.status(201).json({
      batchId: result.batch.id,
      mode: body.mode,
      lessonIds: result.lessons.map((lesson) => lesson.id),
      confirmedCount: result.lessons.length,
      pendingCount: 0,
    });
  }),
);
