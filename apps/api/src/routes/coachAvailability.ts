import { Router } from "express";
import { and, asc, eq, gt, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import type {
  LessonLocation,
  AvailabilityConfig,
  AvailabilityPreviewDay,
  AvailabilityPreviewQuery,
  AvailabilityPreviewResponse,
  AvailabilitySeason,
  AvailabilityOverride,
  BlockedTime,
  CopyNextYearResponse,
  CreateBlockedTimeBody,
  CreateLocationBody,
  CreateOverrideBody,
  CreatePoolClosureBody,
  CreatePoolClosureYearlyBody,
  CreateSeasonBody,
  OverrideDeleteResponse,
  OverrideMutationResponse,
  PatchAvailabilityConfigBody,
  PatchLocationBody,
  PatchLocationsOrderBody,
  PatchOverrideBody,
  PatchPoolClosureBody,
  PatchPoolClosureYearlyBody,
  PatchSeasonBody,
  PoolClosure,
  PoolClosureDeleteResponse,
  PoolClosureImpactLesson,
  PoolClosureImpactPreviewBody,
  PoolClosureImpactResponse,
  PoolClosureMutationResponse,
  PoolClosureYearly,
  PoolClosureYearlyMutationResponse,
  SeasonDeleteResponse,
  SeasonMutationResponse,
  SeasonWithIsCurrent,
  DriveTime,
  UpsertManualDriveTimeBody,
} from "@swim-app/shared";
import {
  AvailabilityPreviewQuerySchema,
  CreateBlockedTimeBodySchema,
  CreateLocationBodySchema,
  CreateOverrideBodySchema,
  CreatePoolClosureBodySchema,
  CreatePoolClosureYearlyBodySchema,
  CreateSeasonBodySchema,
  PatchAvailabilityConfigBodySchema,
  PatchLocationBodySchema,
  PatchLocationsOrderBodySchema,
  PatchOverrideBodySchema,
  PatchPoolClosureBodySchema,
  PatchPoolClosureYearlyBodySchema,
  PatchSeasonBodySchema,
  PoolClosureImpactPreviewBodySchema,
  UpsertManualDriveTimeBodySchema,
  closureCoversDate,
  yearlyClosureCoversDate,
  findActiveSeasonId,
} from "@swim-app/shared";
import { db } from "../db/client";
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
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import { z } from "zod";
import { mapConfigRow, mapOverrideRow, mapSeasonRow } from "../lib/availabilityMappers";
import { fetchAvailabilityDefaults } from "../lib/availabilityQueries";
import { effectiveHours } from "../lib/effectiveHours";
import {
  computeImpactWarnings,
  dstStartDate,
  type UpcomingLessonForWarning,
} from "../lib/availabilityWarnings";
import {
  autoMoveLessonsForClosure,
  autoMoveLessonsForHide,
  autoMoveLessonsForYearlyClosure,
  type PoolAutoMoveResult as EnginePoolAutoMoveResult,
} from "../services/poolAutoMove";
import {
  recomputeAllPoolDriveTimes,
  recomputePoolDriveTimes,
} from "../services/driveTimes/compute";
import { syncLessonToGoogle } from "../services/googleCalendarSync";
import { sendLessonEmailOutboxRow } from "../services/emails/sender";

export const coachAvailabilityRouter = Router();

// Post-commit fan-out shared by every endpoint that runs the auto-move
// engine. Google Calendar sync + outbox email send each run as their
// own microtask so the HTTP response returns immediately after the tx
// commits; retries and error handling live inside each service.
function fanOutAutoMove(result: EnginePoolAutoMoveResult): void {
  for (const moved of result.moved) {
    queueMicrotask(() => {
      void syncLessonToGoogle(moved.lessonId);
    });
    queueMicrotask(() => {
      void sendLessonEmailOutboxRow(moved.outboxId);
    });
  }
}

// ── Locations ─────────────────────────────────────────────────────────────────

coachAvailabilityRouter.get(
  "/locations",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select()
      .from(lessonLocations)
      .where(isNull(lessonLocations.householdId))
      .orderBy(asc(lessonLocations.priority), asc(lessonLocations.createdAt));

    const body: LessonLocation[] = rows.map((row) => ({
      id: row.id,
      name: row.name,
      address: row.address,
      city: row.city,
      state: row.state,
      zip: row.zip,
      isHomePool: false,
      isActive: row.isActive,
      priority: row.priority,
      isDefaultHomePool: false,
      approvalStatus: row.approvalStatus,
      approvalReason: row.approvalReason,
      driveTimeFailedAt: row.driveTimeFailedAt?.toISOString() ?? null,
    }));

    res.json(body);
  }),
);

coachAvailabilityRouter.post(
  "/locations",
  validate({ body: CreateLocationBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as CreateLocationBody;

    // New shared pools land at the bottom of the priority list. Jason can
    // reorder via PATCH /coach/locations/order; the resolver and pickers
    // will treat the pool as low-priority until he drags it.
    const newLocation = await db.transaction(async (tx) => {
      const maxRow = await tx
        .select({ max: sql<number | null>`MAX(${lessonLocations.priority})` })
        .from(lessonLocations)
        .where(isNull(lessonLocations.householdId));
      const nextPriority = (maxRow[0]?.max ?? 0) + 1;

      const rows = await tx
        .insert(lessonLocations)
        .values({
          name: body.name,
          address: body.address,
          city: body.city,
          state: body.state,
          zip: body.zip,
          householdId: null,
          isActive: true,
          priority: nextPriority,
        })
        .returning();
      return rows[0]!;
    });

    // ADR 044: compute drive times AFTER the tx commits so the google
    // call never runs inside an open connection. Failure flags on the
    // pool so the UI can offer a retry; the pool itself is already
    // committed and visible either way.
    await recomputePoolDriveTimes(newLocation.id);

    const responseBody: LessonLocation = {
      id: newLocation.id,
      name: newLocation.name,
      address: newLocation.address,
      city: newLocation.city,
      state: newLocation.state,
      zip: newLocation.zip,
      isHomePool: false,
      isActive: newLocation.isActive,
      priority: newLocation.priority,
      isDefaultHomePool: false,
      approvalStatus: newLocation.approvalStatus,
      approvalReason: newLocation.approvalReason,
      driveTimeFailedAt: newLocation.driveTimeFailedAt?.toISOString() ?? null,
    };

    res.status(201).json(responseBody);
  }),
);

const LocationIdParamsSchema = z.object({ id: z.string().uuid() });

coachAvailabilityRouter.patch(
  "/locations/:id",
  validate({ params: LocationIdParamsSchema, body: PatchLocationBodySchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as PatchLocationBody;

    const hiding = body.isActive === false;
    const result = await db.transaction(async (tx) => {
      // When hiding, auto-move all upcoming lessons at the pool first.
      // If any lesson can't be moved, bail out WITHOUT flipping
      // is_active so the coach's UI can show the dialog and Jason
      // either frees up a destination or reschedules by hand. The
      // engine's writes are still safe to rollback because everything
      // happens inside this tx.
      let autoMove: EnginePoolAutoMoveResult | null = null;
      if (hiding) {
        autoMove = await autoMoveLessonsForHide({
          tx,
          locationId: id,
          actorId: req.profile.id,
        });
        if (autoMove.needsAttention.length > 0) {
          return { kind: "blocked" as const, needsAttention: autoMove.needsAttention };
        }
      }

      const rows = await tx
        .update(lessonLocations)
        .set({
          ...(body.name !== undefined && { name: body.name }),
          ...(body.address !== undefined && { address: body.address }),
          ...(body.city !== undefined && { city: body.city }),
          ...(body.state !== undefined && { state: body.state }),
          ...(body.zip !== undefined && { zip: body.zip }),
          ...(body.isActive !== undefined && { isActive: body.isActive }),
        })
        .where(and(eq(lessonLocations.id, id), isNull(lessonLocations.householdId)))
        .returning();
      return { kind: "ok" as const, updated: rows[0], autoMove };
    });

    if (result.kind === "blocked") {
      res.status(409).json({
        error: "pool_hide_blocked",
        needsAttention: result.needsAttention,
      });
      return;
    }

    if (!result.updated) {
      res.status(404).json({ error: "Location not found" });
      return;
    }
    const updated = result.updated;

    if (result.autoMove) fanOutAutoMove(result.autoMove);

    // ADR 044: any address-shape change (address/city/state/zip) invalidates
    // every drive-time row touching this pool. Recompute after the tx
    // commits. Name-only / is-active-only edits skip the Google call.
    const addressChanged =
      body.address !== undefined ||
      body.city !== undefined ||
      body.state !== undefined ||
      body.zip !== undefined;
    if (addressChanged) {
      await recomputePoolDriveTimes(updated.id);
    }

    const responseBody: LessonLocation & { autoMove?: EnginePoolAutoMoveResult } = {
      id: updated.id,
      name: updated.name,
      address: updated.address,
      city: updated.city,
      state: updated.state,
      zip: updated.zip,
      isHomePool: updated.householdId !== null,
      isActive: updated.isActive,
      priority: updated.priority,
      isDefaultHomePool: updated.isDefaultHomePool,
      approvalStatus: updated.approvalStatus,
      approvalReason: updated.approvalReason,
      driveTimeFailedAt: updated.driveTimeFailedAt?.toISOString() ?? null,
      ...(result.autoMove ? { autoMove: result.autoMove } : {}),
    };

    res.json(responseBody);
  }),
);

// ── Availability config ───────────────────────────────────────────────────────

coachAvailabilityRouter.get(
  "/availability-config",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db.select().from(availabilityConfig).limit(1);
    const config = rows[0];

    if (!config) {
      res.status(404).json({ error: "Availability config not found" });
      return;
    }

    const body: AvailabilityConfig = {
      id: config.id,
      maxDailyLessonMinutes: config.maxDailyLessonMinutes,
      bookingMinAdvanceHours: config.bookingMinAdvanceHours,
      bookingMaxAdvanceWeeks: config.bookingMaxAdvanceWeeks,
      defaultTeachesDays: config.defaultTeachesDays,
      defaultStartTime: config.defaultStartTime.slice(0, 5),
      defaultEndTime: config.defaultEndTime.slice(0, 5),
      maxFamilyPoolDriveMinutes: config.maxFamilyPoolDriveMinutes,
      driveTimeBufferMinutes: config.driveTimeBufferMinutes,
    };

    res.json(body);
  }),
);

coachAvailabilityRouter.patch(
  "/availability-config",
  validate({ body: PatchAvailabilityConfigBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as PatchAvailabilityConfigBody;

    const existing = await db.select().from(availabilityConfig).limit(1);
    if (!existing[0]) {
      res.status(404).json({ error: "Availability config not found" });
      return;
    }

    // Validate the resulting start < end when only one side is being changed.
    const nextStart = body.defaultStartTime ?? existing[0].defaultStartTime.slice(0, 5);
    const nextEnd = body.defaultEndTime ?? existing[0].defaultEndTime.slice(0, 5);
    if (nextStart >= nextEnd) {
      res.status(422).json({ error: "Default end time must be after default start time." });
      return;
    }

    const previous = existing[0];
    const coachId = req.profile.id;

    const updated = await db.transaction(async (tx) => {
      const rows = await tx
        .update(availabilityConfig)
        .set({
          ...(body.maxDailyLessonMinutes !== undefined && { maxDailyLessonMinutes: body.maxDailyLessonMinutes }),
          ...(body.bookingMinAdvanceHours !== undefined && { bookingMinAdvanceHours: body.bookingMinAdvanceHours }),
          ...(body.bookingMaxAdvanceWeeks !== undefined && { bookingMaxAdvanceWeeks: body.bookingMaxAdvanceWeeks }),
          ...(body.defaultTeachesDays !== undefined && { defaultTeachesDays: body.defaultTeachesDays }),
          ...(body.defaultStartTime !== undefined && { defaultStartTime: body.defaultStartTime }),
          ...(body.defaultEndTime !== undefined && { defaultEndTime: body.defaultEndTime }),
          ...(body.maxFamilyPoolDriveMinutes !== undefined && { maxFamilyPoolDriveMinutes: body.maxFamilyPoolDriveMinutes }),
          ...(body.driveTimeBufferMinutes !== undefined && { driveTimeBufferMinutes: body.driveTimeBufferMinutes }),
        })
        .where(eq(availabilityConfig.id, previous.id))
        .returning();

      const next = rows[0]!;

      if (
        body.bookingMinAdvanceHours !== undefined &&
        body.bookingMinAdvanceHours !== previous.bookingMinAdvanceHours
      ) {
        await tx.insert(coachAuditLog).values({
          coachId,
          actorId: coachId,
          action: "availability_config_booking_min_advance_hours_updated",
          payload: {
            previousValue: previous.bookingMinAdvanceHours,
            newValue: next.bookingMinAdvanceHours,
          },
        });
      }

      return next;
    });

    const responseBody: AvailabilityConfig = {
      id: updated.id,
      maxDailyLessonMinutes: updated.maxDailyLessonMinutes,
      bookingMinAdvanceHours: updated.bookingMinAdvanceHours,
      bookingMaxAdvanceWeeks: updated.bookingMaxAdvanceWeeks,
      defaultTeachesDays: updated.defaultTeachesDays,
      defaultStartTime: updated.defaultStartTime.slice(0, 5),
      defaultEndTime: updated.defaultEndTime.slice(0, 5),
      maxFamilyPoolDriveMinutes: updated.maxFamilyPoolDriveMinutes,
      driveTimeBufferMinutes: updated.driveTimeBufferMinutes,
    };

    res.json(responseBody);
  }),
);

// ── Blocked times ─────────────────────────────────────────────────────────────

coachAvailabilityRouter.get(
  "/blocked-times",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select()
      .from(blockedTimes)
      .orderBy(asc(blockedTimes.startsAt));

    const body: BlockedTime[] = rows.map((row) => ({
      id: row.id,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      locationId: row.locationId ?? null,
      note: row.note ?? null,
      createdAt: row.createdAt.toISOString(),
    }));

    res.json(body);
  }),
);

coachAvailabilityRouter.post(
  "/blocked-times",
  validate({ body: CreateBlockedTimeBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as CreateBlockedTimeBody;

    if (body.endsAt <= body.startsAt) {
      res.status(422).json({ error: "endsAt must be after startsAt" });
      return;
    }

    const rows = await db
      .insert(blockedTimes)
      .values({
        startsAt: new Date(body.startsAt),
        endsAt: new Date(body.endsAt),
        ...(body.locationId !== undefined && { locationId: body.locationId }),
        ...(body.note !== undefined && { note: body.note }),
      })
      .returning();

    const created = rows[0]!;

    const responseBody: BlockedTime = {
      id: created.id,
      startsAt: created.startsAt.toISOString(),
      endsAt: created.endsAt.toISOString(),
      locationId: created.locationId ?? null,
      note: created.note ?? null,
      createdAt: created.createdAt.toISOString(),
    };

    res.status(201).json(responseBody);
  }),
);

const BlockedTimeIdParamsSchema = z.object({ id: z.string().uuid() });

coachAvailabilityRouter.delete(
  "/blocked-times/:id",
  validate({ params: BlockedTimeIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };

    const deleted = await db.delete(blockedTimes).where(eq(blockedTimes.id, id)).returning({ id: blockedTimes.id });

    if (deleted.length === 0) {
      res.status(404).json({ error: "Blocked time not found" });
      return;
    }

    res.status(204).end();
  }),
);

// ── Pool drive times (ADR 044) ────────────────────────────────────────────────
// Replaces the pre-ADR-044 /travel-buffers endpoints. GET returns one row per
// directional pair between active pools — google rows, manual rows, and
// synthetic 'default' rows for pairs with no stored entry (so the coach UI
// can show every pair without the client having to compute the product).
// PUT/DELETE operate on manual overrides only. Google-sourced rows are
// written by the drive-time compute flow on pool create/edit and
// "Recalculate drive times" (see services/driveTimes).

coachAvailabilityRouter.get(
  "/drive-times",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db.select().from(poolDriveTimes);
    const body: DriveTime[] = rows.map((row) => ({
      fromLocationId: row.fromLocationId,
      toLocationId: row.toLocationId,
      minutes: row.minutes,
      source: row.source,
      computedAt: row.computedAt.toISOString(),
    }));
    res.json(body);
  }),
);

// Coach-only roster of every active approved pool (shared + home). Powers
// the drive-times table on /coach/availability?tab=pools — Jason needs pair labels and
// per-pool retry chips for parent-added home pools, not just the three
// shared pools from GET /coach/locations. Pending + rejected home pools
// are excluded: the booking resolver skips them and the matrix compute
// doesn't persist their rows either.
coachAvailabilityRouter.get(
  "/pool-roster",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select()
      .from(lessonLocations)
      .where(
        and(
          eq(lessonLocations.isActive, true),
          eq(lessonLocations.approvalStatus, "approved"),
        ),
      )
      .orderBy(asc(lessonLocations.priority), asc(lessonLocations.createdAt));
    const body: LessonLocation[] = rows.map((row) => ({
      id: row.id,
      name: row.name,
      address: row.address,
      city: row.city,
      state: row.state,
      zip: row.zip,
      isHomePool: row.householdId !== null,
      isActive: row.isActive,
      priority: row.priority,
      isDefaultHomePool: row.isDefaultHomePool,
      approvalStatus: row.approvalStatus,
      approvalReason: row.approvalReason,
      driveTimeFailedAt: row.driveTimeFailedAt?.toISOString() ?? null,
    }));
    res.json(body);
  }),
);

const DriveTimePairParamsSchema = z.object({
  fromId: z.string().uuid(),
  toId: z.string().uuid(),
});

// Upsert a manual override. Manual rows win over any existing google row
// for the same pair and are used as entered (no buffer added at read time).
coachAvailabilityRouter.put(
  "/drive-times/:fromId/:toId",
  validate({ params: DriveTimePairParamsSchema, body: UpsertManualDriveTimeBodySchema }),
  asyncHandler(async (req, res) => {
    const { fromId, toId } = req.params as { fromId: string; toId: string };
    const body = req.body as UpsertManualDriveTimeBody;

    if (fromId === toId) {
      res.status(422).json({ error: "fromId and toId must be different locations" });
      return;
    }

    const namedPools = await db
      .select({ id: lessonLocations.id })
      .from(lessonLocations)
      .where(and(inArray(lessonLocations.id, [fromId, toId]), isNull(lessonLocations.householdId)));

    if (namedPools.length < 2) {
      res.status(422).json({ error: "Manual drive-time overrides can only be set between named pools" });
      return;
    }

    const rows = await db
      .insert(poolDriveTimes)
      .values({
        fromLocationId: fromId,
        toLocationId: toId,
        minutes: body.minutes,
        source: "manual",
      })
      .onConflictDoUpdate({
        target: [poolDriveTimes.fromLocationId, poolDriveTimes.toLocationId],
        set: { minutes: body.minutes, source: "manual", computedAt: new Date() },
      })
      .returning();

    const upserted = rows[0]!;
    const responseBody: DriveTime = {
      fromLocationId: upserted.fromLocationId,
      toLocationId: upserted.toLocationId,
      minutes: upserted.minutes,
      source: upserted.source,
      computedAt: upserted.computedAt.toISOString(),
    };
    res.json(responseBody);
  }),
);

// Delete a manual override. The slot engine falls back to the google row if
// one exists for the pair, otherwise to the 30-min default.
coachAvailabilityRouter.delete(
  "/drive-times/:fromId/:toId",
  validate({ params: DriveTimePairParamsSchema }),
  asyncHandler(async (req, res) => {
    const { fromId, toId } = req.params as { fromId: string; toId: string };

    const deleted = await db
      .delete(poolDriveTimes)
      .where(
        and(
          eq(poolDriveTimes.fromLocationId, fromId),
          eq(poolDriveTimes.toLocationId, toId),
          eq(poolDriveTimes.source, "manual"),
        ),
      )
      .returning({ fromLocationId: poolDriveTimes.fromLocationId });

    if (deleted.length === 0) {
      res.status(404).json({ error: "Manual drive-time override not found" });
      return;
    }

    res.status(204).end();
  }),
);

// POST /coach/drive-times/recalculate — full-matrix recompute across every
// active pool (shared + home). Preserves manual rows. Also the one-time
// backfill: running it on an empty pool_drive_times table seeds every
// pair as source='google' (or reports failure so Jason can retry).
coachAvailabilityRouter.post(
  "/drive-times/recalculate",
  validate({}),
  asyncHandler(async (req, res) => {
    const outcome = await recomputeAllPoolDriveTimes();
    if (!outcome.computed) {
      // Log server-side so Jason can see the Google error in the API
      // logs during local dev. The response carries the same reason +
      // truncated detail so the UI can surface it in the network tab
      // / toast. Cap at 200 chars to match markPoolDriveTimeFailure —
      // Google's error text can occasionally echo contextual bits of
      // the request, and the client-facing 502 body shouldn't carry
      // more than the short reason summary.
      req.log.warn(
        { reason: outcome.reason?.reason, detail: outcome.reason?.detail },
        "drive-times recalculate failed",
      );
      const rawDetail = outcome.reason?.detail ?? "";
      const detail = rawDetail.length > 200 ? `${rawDetail.slice(0, 200)}…` : rawDetail;
      res.status(502).json({
        error: "drive_times_recalculate_failed",
        reason: outcome.reason?.reason ?? "unknown",
        detail,
      });
      return;
    }
    res.json({ computed: true, cellCount: outcome.cellCount });
  }),
);

// ── Availability seasons ─────────────────────────────────────────────────────

const SeasonIdParamsSchema = z.object({ id: z.string().uuid() });
const OverrideIdParamsSchema = z.object({ id: z.string().uuid() });

function isValidTimeGranularity(time: string | null | undefined): boolean {
  if (time === null || time === undefined) return true;
  if (!/^\d{2}:\d{2}$/.test(time)) return false;
  const minute = Number(time.slice(3, 5));
  return minute === 0 || minute === 15 || minute === 30 || minute === 45;
}

function hasWeekday(days: number[]): boolean {
  return days.some((day) => day >= 1 && day <= 5);
}

function hasWeekend(days: number[]): boolean {
  return days.some((day) => day === 6 || day === 7);
}

// Validates season fields. Returns an error code on failure, null on success.
function validateSeasonFields(fields: {
  startDate: string;
  endDate: string;
  teachesDays: number[];
  weekdayStartTime: string | null;
  weekdayEndTime: string | null;
  weekendStartTime: string | null;
  weekendEndTime: string | null;
}): string | null {
  if (fields.endDate < fields.startDate) return "end_date_before_start";
  if (!isValidTimeGranularity(fields.weekdayStartTime)) return "invalid_time_granularity";
  if (!isValidTimeGranularity(fields.weekdayEndTime)) return "invalid_time_granularity";
  if (!isValidTimeGranularity(fields.weekendStartTime)) return "invalid_time_granularity";
  if (!isValidTimeGranularity(fields.weekendEndTime)) return "invalid_time_granularity";

  const teachesWeekday = hasWeekday(fields.teachesDays);
  const teachesWeekend = hasWeekend(fields.teachesDays);

  if (teachesWeekday && fields.weekdayStartTime === null) return "weekday_start_required";
  if (!teachesWeekday && fields.weekdayStartTime !== null) return "weekday_start_without_weekday";
  if (teachesWeekday && fields.weekdayEndTime === null) return "weekday_end_required";
  if (!teachesWeekday && fields.weekdayEndTime !== null) return "weekday_end_without_weekday";

  if (teachesWeekend && fields.weekendStartTime === null) return "weekend_start_required";
  if (!teachesWeekend && fields.weekendStartTime !== null) return "weekend_start_without_weekend";
  if (teachesWeekend && fields.weekendEndTime === null) return "weekend_end_required";
  if (!teachesWeekend && fields.weekendEndTime !== null) return "weekend_end_without_weekend";

  if (fields.weekdayStartTime !== null && fields.weekdayEndTime !== null && fields.weekdayStartTime >= fields.weekdayEndTime) {
    return "start_not_before_end";
  }
  if (fields.weekendStartTime !== null && fields.weekendEndTime !== null && fields.weekendStartTime >= fields.weekendEndTime) {
    return "start_not_before_end";
  }
  return null;
}

function toSeasonWithIsCurrent(
  season: AvailabilitySeason,
  allSeasons: AvailabilitySeason[],
  todayIso: string,
): SeasonWithIsCurrent {
  const activeId = findActiveSeasonId(allSeasons, todayIso);
  return { ...season, isCurrent: activeId === season.id };
}

async function findOverlappingSeason(
  startDate: string,
  endDate: string,
  excludeId: string | null,
): Promise<string | null> {
  const whereClause = excludeId === null
    ? and(
        lte(availabilitySeasons.startDate, endDate),
        gte(availabilitySeasons.endDate, startDate),
      )
    : and(
        lte(availabilitySeasons.startDate, endDate),
        gte(availabilitySeasons.endDate, startDate),
        ne(availabilitySeasons.id, excludeId),
      );
  const rows = await db
    .select({ id: availabilitySeasons.id, name: availabilitySeasons.name })
    .from(availabilitySeasons)
    .where(whereClause)
    .limit(1);
  return rows[0] ? rows[0].name : null;
}

function todayInLA(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// Fetches upcoming approved+pending lessons for impact-warning computation,
// enriched with swimmer first names and pool name for the coach-only warning UI.
// Archived swimmers are excluded so warnings never surface ghost names.
//
// COACH-ONLY: the returned shape (`swimmerFirstNames`, `poolName`) is personal
// data for other households' kids. Never surface it to a parent or public route.
// Only call this inside handlers mounted under /coach (guarded by `requireCoach`).
async function fetchUpcomingLessons(): Promise<UpcomingLessonForWarning[]> {
  const lessonRows = await db
    .select({
      id: lessons.id,
      startsAt: lessons.startsAt,
      durationMinutes: lessons.durationMinutes,
      poolName: lessonLocations.name,
    })
    .from(lessons)
    .innerJoin(lessonLocations, eq(lessons.locationId, lessonLocations.id))
    .where(and(inArray(lessons.status, ["pending", "approved"]), gt(lessons.startsAt, new Date())));

  if (lessonRows.length === 0) return [];

  const swimmerRows = await db
    .select({
      lessonId: lessonSwimmers.lessonId,
      firstName: swimmers.firstName,
    })
    .from(lessonSwimmers)
    .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
    .where(
      and(
        inArray(lessonSwimmers.lessonId, lessonRows.map((row) => row.id)),
        isNull(swimmers.archivedAt),
      ),
    );

  const firstNamesByLesson = new Map<string, string[]>();
  for (const row of swimmerRows) {
    const list = firstNamesByLesson.get(row.lessonId) ?? [];
    list.push(row.firstName);
    firstNamesByLesson.set(row.lessonId, list);
  }

  return lessonRows.map((row) => ({
    id: row.id,
    startsAt: row.startsAt,
    durationMinutes: row.durationMinutes,
    swimmerFirstNames: firstNamesByLesson.get(row.id) ?? [],
    poolName: row.poolName,
  }));
}

coachAvailabilityRouter.get(
  "/seasons",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select()
      .from(availabilitySeasons)
      .orderBy(asc(availabilitySeasons.startDate));

    const seasons = rows.map(mapSeasonRow);
    const today = todayInLA();
    const body: SeasonWithIsCurrent[] = seasons.map((season) =>
      toSeasonWithIsCurrent(season, seasons, today),
    );
    res.json(body);
  }),
);

coachAvailabilityRouter.post(
  "/seasons",
  validate({ body: CreateSeasonBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as CreateSeasonBody;

    const invalid = validateSeasonFields({
      startDate: body.startDate,
      endDate: body.endDate,
      teachesDays: body.teachesDays,
      weekdayStartTime: body.weekdayStartTime,
      weekdayEndTime: body.weekdayEndTime,
      weekendStartTime: body.weekendStartTime,
      weekendEndTime: body.weekendEndTime,
    });
    if (invalid !== null) {
      res.status(422).json({ error: invalid });
      return;
    }

    const existing = await db
      .select({ id: availabilitySeasons.id })
      .from(availabilitySeasons)
      .where(eq(availabilitySeasons.startDate, body.startDate))
      .limit(1);
    if (existing[0]) {
      res.status(422).json({ error: "season_date_taken" });
      return;
    }

    const overlappingName = await findOverlappingSeason(body.startDate, body.endDate, null);
    if (overlappingName !== null) {
      res.status(422).json({ error: "season_overlap", conflictingSeasonName: overlappingName });
      return;
    }

    try {
      const inserted = await db
        .insert(availabilitySeasons)
        .values({
          name: body.name,
          startDate: body.startDate,
          endDate: body.endDate,
          teachesDays: body.teachesDays,
          weekdayStartTime: body.weekdayStartTime,
          weekdayEndTime: body.weekdayEndTime,
          weekendStartTime: body.weekendStartTime,
          weekendEndTime: body.weekendEndTime,
          startsAtDst: body.startsAtDst ?? false,
        })
        .returning();

      const season = mapSeasonRow(inserted[0]!);
      const allRows = await db.select().from(availabilitySeasons);
      const overrideRows = await db.select().from(availabilityOverrides);
      const allSeasons = allRows.map(mapSeasonRow);
      const overrides = overrideRows.map(mapOverrideRow);
      const seasonsBefore = allSeasons.filter((s) => s.id !== season.id);

      const defaults = await fetchAvailabilityDefaults();
      const upcoming = await fetchUpcomingLessons();
      const warnings = computeImpactWarnings(upcoming, seasonsBefore, overrides, allSeasons, overrides, defaults);

      const responseBody: SeasonMutationResponse = {
        season: toSeasonWithIsCurrent(season, allSeasons, todayInLA()),
        warnings,
      };
      res.status(201).json(responseBody);
    } catch (err) {
      req.log.error({ err, route: "POST /coach/seasons" }, "availability mutation failed");
      throw err;
    }
  }),
);

coachAvailabilityRouter.patch(
  "/seasons/:id",
  validate({ params: SeasonIdParamsSchema, body: PatchSeasonBodySchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as PatchSeasonBody;

    const existingRows = await db
      .select()
      .from(availabilitySeasons)
      .where(eq(availabilitySeasons.id, id))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: "Season not found" });
      return;
    }

    const next = {
      name: body.name ?? existing.name,
      startDate: body.startDate ?? existing.startDate,
      endDate: body.endDate ?? existing.endDate,
      teachesDays: body.teachesDays ?? existing.teachesDays,
      weekdayStartTime: body.weekdayStartTime !== undefined ? body.weekdayStartTime : existing.weekdayStartTime,
      weekdayEndTime: body.weekdayEndTime !== undefined ? body.weekdayEndTime : existing.weekdayEndTime,
      weekendStartTime: body.weekendStartTime !== undefined ? body.weekendStartTime : existing.weekendStartTime,
      weekendEndTime: body.weekendEndTime !== undefined ? body.weekendEndTime : existing.weekendEndTime,
      startsAtDst: body.startsAtDst ?? existing.startsAtDst,
    };

    const invalid = validateSeasonFields({
      startDate: next.startDate,
      endDate: next.endDate,
      teachesDays: next.teachesDays,
      weekdayStartTime: next.weekdayStartTime,
      weekdayEndTime: next.weekdayEndTime,
      weekendStartTime: next.weekendStartTime,
      weekendEndTime: next.weekendEndTime,
    });
    if (invalid !== null) {
      res.status(422).json({ error: invalid });
      return;
    }

    if (next.startDate !== existing.startDate) {
      const clash = await db
        .select({ id: availabilitySeasons.id })
        .from(availabilitySeasons)
        .where(eq(availabilitySeasons.startDate, next.startDate))
        .limit(1);
      if (clash[0]) {
        res.status(422).json({ error: "season_date_taken" });
        return;
      }
    }

    if (next.startDate !== existing.startDate || next.endDate !== existing.endDate) {
      const overlappingName = await findOverlappingSeason(next.startDate, next.endDate, id);
      if (overlappingName !== null) {
        res.status(422).json({ error: "season_overlap", conflictingSeasonName: overlappingName });
        return;
      }
    }

    try {
      const updated = await db
        .update(availabilitySeasons)
        .set(next)
        .where(eq(availabilitySeasons.id, id))
        .returning();

      const season = mapSeasonRow(updated[0]!);
      const allRows = await db.select().from(availabilitySeasons);
      const overrideRows = await db.select().from(availabilityOverrides);
      const allSeasons = allRows.map(mapSeasonRow);
      const overrides = overrideRows.map(mapOverrideRow);
      const seasonsBefore = allSeasons.map((s) => (s.id === id ? mapSeasonRow(existing) : s));

      const defaults = await fetchAvailabilityDefaults();
      const upcoming = await fetchUpcomingLessons();
      const warnings = computeImpactWarnings(upcoming, seasonsBefore, overrides, allSeasons, overrides, defaults);

      const responseBody: SeasonMutationResponse = {
        season: toSeasonWithIsCurrent(season, allSeasons, todayInLA()),
        warnings,
      };
      res.json(responseBody);
    } catch (err) {
      req.log.error({ err, route: "PATCH /coach/seasons/:id", seasonId: id }, "availability mutation failed");
      throw err;
    }
  }),
);

// GET /coach/seasons/:id/delete-impact
//
// Dry-run that answers "if I delete this season, which upcoming lessons
// would fall outside the hours that would then be in effect?". Used by
// the Edit modal's Delete confirm step so the coach can see the impact
// before committing. Mirrors the computation in DELETE /coach/seasons/:id
// (same `computeImpactWarnings` call) so the preview matches what the
// final mutation would return.
coachAvailabilityRouter.get(
  "/seasons/:id/delete-impact",
  validate({ params: SeasonIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };

    const existingRows = await db
      .select()
      .from(availabilitySeasons)
      .where(eq(availabilitySeasons.id, id));
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: "Season not found" });
      return;
    }

    const allSeasonRows = await db.select().from(availabilitySeasons);
    const overrideRows = await db.select().from(availabilityOverrides);
    const all = allSeasonRows.map(mapSeasonRow);
    const overrides = overrideRows.map(mapOverrideRow);
    const after = all.filter((season) => season.id !== id);
    const defaults = await fetchAvailabilityDefaults();
    const upcoming = await fetchUpcomingLessons();
    const warnings = computeImpactWarnings(
      upcoming,
      all,
      overrides,
      after,
      overrides,
      defaults,
    );
    const responseBody: SeasonDeleteResponse = { warnings };
    res.json(responseBody);
  }),
);

coachAvailabilityRouter.delete(
  "/seasons/:id",
  validate({ params: SeasonIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };

    try {
      const deleted = await db
        .delete(availabilitySeasons)
        .where(eq(availabilitySeasons.id, id))
        .returning();
      if (deleted.length === 0) {
        res.status(404).json({ error: "Season not found" });
        return;
      }

      const deletedSeason = mapSeasonRow(deleted[0]!);
      const remainingRows = await db.select().from(availabilitySeasons);
      const overrideRows = await db.select().from(availabilityOverrides);
      const remaining = remainingRows.map(mapSeasonRow);
      const overrides = overrideRows.map(mapOverrideRow);
      const seasonsBefore = [...remaining, deletedSeason];
      const defaults = await fetchAvailabilityDefaults();
      const upcoming = await fetchUpcomingLessons();
      const warnings = computeImpactWarnings(upcoming, seasonsBefore, overrides, remaining, overrides, defaults);

      const responseBody: SeasonDeleteResponse = { warnings };
      res.json(responseBody);
    } catch (err) {
      req.log.error({ err, route: "DELETE /coach/seasons/:id", seasonId: id }, "availability mutation failed");
      throw err;
    }
  }),
);

// POST /coach/seasons/copy-next-year
//
// Roll the current cycle forward one year. Rules:
//   1. "Current cycle" = seasons whose start_date is within 12 months of the
//      latest season's start_date. Older rows (prior cycles) are left alone.
//   2. For each candidate, compute `nextStart = startDate + 1 year` (or that
//      year's DST start when `startsAtDst = true`).
//   3. Skip rows whose `nextStart` already exists (idempotent on repeated
//      calls) OR whose prior-year sibling `prevStart` already exists (so a
//      row that was itself produced by a previous copy run isn't re-copied).
//
// The `prevStart` check assumes manually-created rows don't happen to share a
// start_date with a hypothetical prior-year version. If a coach hand-creates a
// season on a date that would also be the prior-year date of some other row,
// that other row will be skipped on the next copy. Flagged as a known edge
// case; revisit if it ever bites.
coachAvailabilityRouter.post(
  "/seasons/copy-next-year",
  validate({}),
  asyncHandler(async (_req, res) => {
    const existingRows = await db.select().from(availabilitySeasons);
    const existingDates = new Set(existingRows.map((row) => row.startDate));

    // Only consider seasons whose startDate is within 12 months of the latest
    // season's startDate: those make up the "current cycle" Jason wants to roll
    // forward. Older seasons from past years are not copied again.
    let latestStart: string | null = null;
    for (const row of existingRows) {
      if (latestStart === null || row.startDate > latestStart) {
        latestStart = row.startDate;
      }
    }
    const cycleCutoff = latestStart === null ? null : addMonthsIso(latestStart, -12);

    // A season is "original" when no prior-year version exists; copies produced
    // by a previous run are skipped so repeated calls stay idempotent.
    const toInsert = existingRows
      .filter((row) => cycleCutoff === null || row.startDate > cycleCutoff)
      .map((row) => {
        const year = Number(row.startDate.slice(0, 4));
        const prevStart = row.startsAtDst
          ? dstStartDate(year - 1)
          : `${year - 1}${row.startDate.slice(4)}`;
        const nextStart = row.startsAtDst
          ? dstStartDate(year + 1)
          : `${year + 1}${row.startDate.slice(4)}`;
        const endYear = Number(row.endDate.slice(0, 4));
        const nextEnd = `${endYear + 1}${row.endDate.slice(4)}`;
        return { row, prevStart, nextStart, nextEnd };
      })
      .filter(({ prevStart, nextStart }) =>
        !existingDates.has(prevStart) && !existingDates.has(nextStart),
      );

    if (toInsert.length === 0) {
      const body: CopyNextYearResponse = { inserted: [] };
      res.status(201).json(body);
      return;
    }

    const inserted = await db
      .insert(availabilitySeasons)
      .values(
        toInsert.map(({ row, nextStart, nextEnd }) => ({
          name: row.name,
          startDate: nextStart,
          endDate: nextEnd,
          teachesDays: row.teachesDays,
          weekdayStartTime: row.weekdayStartTime,
          weekdayEndTime: row.weekdayEndTime,
          weekendStartTime: row.weekendStartTime,
          weekendEndTime: row.weekendEndTime,
          startsAtDst: row.startsAtDst,
        })),
      )
      .returning();

    const responseBody: CopyNextYearResponse = { inserted: inserted.map(mapSeasonRow) };
    res.status(201).json(responseBody);
  }),
);

// ── Availability overrides ───────────────────────────────────────────────────

function validateOverrideShape(fields: {
  kind: "day_off" | "custom_hours";
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
}): string | null {
  if (fields.endDate < fields.startDate) return "invalid_date_range";
  if (fields.kind === "day_off") {
    if (fields.startTime !== null || fields.endTime !== null) return "day_off_with_times";
  } else {
    if (fields.startTime === null || fields.endTime === null) return "custom_hours_missing_times";
    if (fields.startDate !== fields.endDate) return "custom_hours_date_mismatch";
    if (!isValidTimeGranularity(fields.startTime)) return "invalid_time_granularity";
    if (!isValidTimeGranularity(fields.endTime)) return "invalid_time_granularity";
    if (fields.startTime >= fields.endTime) return "start_not_before_end";
  }
  return null;
}

async function hasOverlappingOverride(
  startDate: string,
  endDate: string,
  excludeId: string | null,
): Promise<boolean> {
  // Overlap: existing.start_date <= endDate AND existing.end_date >= startDate.
  // Kind-agnostic: any overlapping override (day_off or custom_hours) conflicts,
  // since a date can only have one source of truth.
  const whereClause = excludeId === null
    ? and(
        lte(availabilityOverrides.startDate, endDate),
        gte(availabilityOverrides.endDate, startDate),
      )
    : and(
        lte(availabilityOverrides.startDate, endDate),
        gte(availabilityOverrides.endDate, startDate),
        ne(availabilityOverrides.id, excludeId),
      );
  const rows = await db
    .select({ id: availabilityOverrides.id })
    .from(availabilityOverrides)
    .where(whereClause)
    .limit(1);
  return rows.length > 0;
}

coachAvailabilityRouter.get(
  "/overrides",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select()
      .from(availabilityOverrides)
      .orderBy(asc(availabilityOverrides.startDate));
    const body: AvailabilityOverride[] = rows.map(mapOverrideRow);
    res.json(body);
  }),
);

coachAvailabilityRouter.post(
  "/overrides",
  validate({ body: CreateOverrideBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as CreateOverrideBody;

    const shape = validateOverrideShape({
      kind: body.kind,
      startDate: body.startDate,
      endDate: body.endDate,
      startTime: body.startTime ?? null,
      endTime: body.endTime ?? null,
    });
    if (shape !== null) {
      res.status(422).json({ error: shape });
      return;
    }

    if (await hasOverlappingOverride(body.startDate, body.endDate, null)) {
      res.status(422).json({ error: "override_conflict" });
      return;
    }

    try {
      const inserted = await db
        .insert(availabilityOverrides)
        .values({
          kind: body.kind,
          startDate: body.startDate,
          endDate: body.endDate,
          startTime: body.startTime ?? null,
          endTime: body.endTime ?? null,
          ...(body.note !== undefined && { note: body.note }),
        })
        .returning();

      const override = mapOverrideRow(inserted[0]!);
      const seasonsRows = await db.select().from(availabilitySeasons);
      const overridesRows = await db.select().from(availabilityOverrides);
      const seasons = seasonsRows.map(mapSeasonRow);
      const overrides = overridesRows.map(mapOverrideRow);
      const overridesBefore = overrides.filter((o) => o.id !== override.id);
      const defaults = await fetchAvailabilityDefaults();
      const upcoming = await fetchUpcomingLessons();
      const warnings = computeImpactWarnings(upcoming, seasons, overridesBefore, seasons, overrides, defaults);

      const responseBody: OverrideMutationResponse = { override, warnings };
      res.status(201).json(responseBody);
    } catch (err) {
      req.log.error({ err, route: "POST /coach/overrides" }, "availability mutation failed");
      throw err;
    }
  }),
);

coachAvailabilityRouter.patch(
  "/overrides/:id",
  validate({ params: OverrideIdParamsSchema, body: PatchOverrideBodySchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as PatchOverrideBody;

    const existingRows = await db
      .select()
      .from(availabilityOverrides)
      .where(eq(availabilityOverrides.id, id))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: "Override not found" });
      return;
    }

    const next = {
      kind: body.kind ?? existing.kind,
      startDate: body.startDate ?? existing.startDate,
      endDate: body.endDate ?? existing.endDate,
      startTime: body.startTime !== undefined ? body.startTime : existing.startTime,
      endTime: body.endTime !== undefined ? body.endTime : existing.endTime,
      note: body.note !== undefined ? body.note : existing.note,
    };

    const shape = validateOverrideShape(next);
    if (shape !== null) {
      res.status(422).json({ error: shape });
      return;
    }

    if (
      (next.startDate !== existing.startDate || next.endDate !== existing.endDate) &&
      (await hasOverlappingOverride(next.startDate, next.endDate, id))
    ) {
      res.status(422).json({ error: "override_conflict" });
      return;
    }

    try {
      const updated = await db
        .update(availabilityOverrides)
        .set(next)
        .where(eq(availabilityOverrides.id, id))
        .returning();

      const override = mapOverrideRow(updated[0]!);
      const seasonsRows = await db.select().from(availabilitySeasons);
      const overridesRows = await db.select().from(availabilityOverrides);
      const seasons = seasonsRows.map(mapSeasonRow);
      const overrides = overridesRows.map(mapOverrideRow);
      const overridesBefore = overrides.map((o) => (o.id === id ? mapOverrideRow(existing) : o));
      const defaults = await fetchAvailabilityDefaults();
      const upcoming = await fetchUpcomingLessons();
      const warnings = computeImpactWarnings(upcoming, seasons, overridesBefore, seasons, overrides, defaults);

      const responseBody: OverrideMutationResponse = { override, warnings };
      res.json(responseBody);
    } catch (err) {
      req.log.error({ err, route: "PATCH /coach/overrides/:id", overrideId: id }, "availability mutation failed");
      throw err;
    }
  }),
);

coachAvailabilityRouter.delete(
  "/overrides/:id",
  validate({ params: OverrideIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };

    try {
      const deleted = await db
        .delete(availabilityOverrides)
        .where(eq(availabilityOverrides.id, id))
        .returning();
      if (deleted.length === 0) {
        res.status(404).json({ error: "Override not found" });
        return;
      }

      const deletedOverride = mapOverrideRow(deleted[0]!);
      const seasonsRows = await db.select().from(availabilitySeasons);
      const overridesRows = await db.select().from(availabilityOverrides);
      const seasons = seasonsRows.map(mapSeasonRow);
      const overrides = overridesRows.map(mapOverrideRow);
      const overridesBefore = [...overrides, deletedOverride];
      const defaults = await fetchAvailabilityDefaults();
      const upcoming = await fetchUpcomingLessons();
      const warnings = computeImpactWarnings(upcoming, seasons, overridesBefore, seasons, overrides, defaults);

      const responseBody: OverrideDeleteResponse = { warnings };
      res.json(responseBody);
    } catch (err) {
      req.log.error({ err, route: "DELETE /coach/overrides/:id", overrideId: id }, "availability mutation failed");
      throw err;
    }
  }),
);

// ── Availability preview ─────────────────────────────────────────────────────

function addDaysIso(date: string, offset: number): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const next = new Date(Date.UTC(year, month - 1, day + offset));
  const nextYear = next.getUTCFullYear();
  const nextMonth = String(next.getUTCMonth() + 1).padStart(2, "0");
  const nextDay = String(next.getUTCDate()).padStart(2, "0");
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

function addMonthsIso(date: string, offset: number): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = Number(date.slice(8, 10));
  const next = new Date(Date.UTC(year, month - 1 + offset, day));
  const nextYear = next.getUTCFullYear();
  const nextMonth = String(next.getUTCMonth() + 1).padStart(2, "0");
  const nextDay = String(next.getUTCDate()).padStart(2, "0");
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

coachAvailabilityRouter.get(
  "/availability-preview",
  validate({ query: AvailabilityPreviewQuerySchema }),
  asyncHandler(async (req, res) => {
    const { from, days } = req.query as unknown as AvailabilityPreviewQuery;

    const [seasonRows, overrideRows, configRows] = await Promise.all([
      db.select().from(availabilitySeasons),
      db.select().from(availabilityOverrides),
      db.select().from(availabilityConfig).limit(1),
    ]);
    const seasons = seasonRows.map(mapSeasonRow);
    const overrides = overrideRows.map(mapOverrideRow);
    const configRow = configRows[0];
    const defaults = configRow ? mapConfigRow(configRow) : null;

    const preview: AvailabilityPreviewDay[] = [];
    for (let index = 0; index < days; index++) {
      const date = addDaysIso(from, index);
      const windows = effectiveHours(date, seasons, overrides, defaults);
      preview.push({
        date,
        state: windows.length === 0 ? "closed" : "open",
        windows,
      });
    }

    const body: AvailabilityPreviewResponse = { days: preview };
    res.json(body);
  }),
);

// ── Pool closures ─────────────────────────────────────────────────────────────

const PoolClosureIdParamsSchema = z.object({ id: z.string().uuid() });

// Overlap: existing.start_date <= endDate AND existing.end_date >= startDate,
// restricted to the same pool. Two closures at the same pool that touch the
// same dates would be redundant at best and confusing at worst, so the API
// rejects the second one.
async function hasOverlappingClosure(
  locationId: string,
  startDate: string,
  endDate: string,
  excludeId: string | null,
): Promise<boolean> {
  const baseClause = and(
    eq(poolClosures.locationId, locationId),
    lte(poolClosures.startDate, endDate),
    gte(poolClosures.endDate, startDate),
  );
  const whereClause = excludeId === null
    ? baseClause
    : and(baseClause, ne(poolClosures.id, excludeId));
  const rows = await db
    .select({ id: poolClosures.id })
    .from(poolClosures)
    .where(whereClause)
    .limit(1);
  return rows.length > 0;
}

function mapPoolClosureRow(row: typeof poolClosures.$inferSelect): PoolClosure {
  return {
    id: row.id,
    locationId: row.locationId,
    startDate: row.startDate,
    endDate: row.endDate,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

// Load the live pending/approved lessons for a named pool whose LA calendar
// date falls inside the given closure window. Enriched with swimmer first
// names and the pool name so the coach modal can label each impacted row.
// COACH-ONLY: the returned shape contains other households' personal data —
// never surface it to a parent or public route. See `fetchUpcomingLessons`
// above for the same pattern used by the season/override impact modal.
async function fetchPoolClosureImpactLessons(
  locationId: string,
  startDate: string,
  endDate: string,
): Promise<PoolClosureImpactLesson[]> {
  const lessonRows = await db
    .select({
      id: lessons.id,
      startsAt: lessons.startsAt,
      durationMinutes: lessons.durationMinutes,
      status: lessons.status,
      poolName: lessonLocations.name,
    })
    .from(lessons)
    .innerJoin(lessonLocations, eq(lessons.locationId, lessonLocations.id))
    .where(
      and(
        eq(lessons.locationId, locationId),
        inArray(lessons.status, ["pending", "approved"]),
        gt(lessons.startsAt, new Date()),
      ),
    );

  const inRange = lessonRows.filter((row) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(row.startsAt);
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
    const laDate = `${get("year")}-${get("month")}-${get("day")}`;
    return closureCoversDate({ startDate, endDate }, laDate);
  });

  if (inRange.length === 0) return [];

  const swimmerRows = await db
    .select({ lessonId: lessonSwimmers.lessonId, firstName: swimmers.firstName })
    .from(lessonSwimmers)
    .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
    .where(
      and(
        inArray(lessonSwimmers.lessonId, inRange.map((row) => row.id)),
        isNull(swimmers.archivedAt),
      ),
    );

  const firstNamesByLesson = new Map<string, string[]>();
  for (const row of swimmerRows) {
    const list = firstNamesByLesson.get(row.lessonId) ?? [];
    list.push(row.firstName);
    firstNamesByLesson.set(row.lessonId, list);
  }

  return inRange
    .map((row) => ({
      lessonId: row.id,
      startsAt: row.startsAt.toISOString(),
      durationMinutes: row.durationMinutes as 30 | 45 | 60,
      swimmerFirstNames: firstNamesByLesson.get(row.id) ?? [],
      poolName: row.poolName,
      status: row.status as "pending" | "approved",
    }))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

coachAvailabilityRouter.get(
  "/pool-closures",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select()
      .from(poolClosures)
      .orderBy(asc(poolClosures.startDate));
    const body: PoolClosure[] = rows.map(mapPoolClosureRow);
    res.json(body);
  }),
);

// GET /coach/pool-closures/:id/impact
//
// Dry-run that previews which pending+approved lessons would be inside the
// closure's current date range. Used by the edit modal's Delete confirm step
// and by the "Add closure" flow to show the coach what they're about to
// disrupt. Mirrors the impact query that POST/PATCH run so the preview
// matches the final response.
coachAvailabilityRouter.get(
  "/pool-closures/:id/impact",
  validate({ params: PoolClosureIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const existingRows = await db
      .select()
      .from(poolClosures)
      .where(eq(poolClosures.id, id))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: "Pool closure not found" });
      return;
    }
    const impactedLessons = await fetchPoolClosureImpactLessons(
      existing.locationId,
      existing.startDate,
      existing.endDate,
    );
    const body: PoolClosureImpactResponse = { impactedLessons };
    res.json(body);
  }),
);

// POST /coach/pool-closures/impact-preview
//
// Dry-run that answers "if I save a closure for this pool and date range, which
// pending/approved lessons would overlap?". Called by the form on submit so
// the coach sees a confirm modal before mutating. No DB writes. Serves both
// add (no closure yet) and edit (closure exists but dates are being changed),
// so the body carries the proposed location+range instead of a closure id.
coachAvailabilityRouter.post(
  "/pool-closures/impact-preview",
  validate({ body: PoolClosureImpactPreviewBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as PoolClosureImpactPreviewBody;
    const impactedLessons = await fetchPoolClosureImpactLessons(
      body.locationId,
      body.startDate,
      body.endDate,
    );
    const responseBody: PoolClosureImpactResponse = { impactedLessons };
    res.json(responseBody);
  }),
);

coachAvailabilityRouter.post(
  "/pool-closures",
  validate({ body: CreatePoolClosureBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as CreatePoolClosureBody;
    const coachId = req.profile.id;

    const locationRows = await db
      .select({ id: lessonLocations.id, householdId: lessonLocations.householdId })
      .from(lessonLocations)
      .where(eq(lessonLocations.id, body.locationId))
      .limit(1);
    const location = locationRows[0];
    if (!location) {
      res.status(422).json({ error: "Location not found" });
      return;
    }
    // Home pools (household-scoped) are not closeable — closures are a
    // named-pool concept. Reject here rather than letting the row land and
    // confusing parents whose home pool suddenly looks unavailable.
    if (location.householdId !== null) {
      res.status(422).json({ error: "pool_closures_named_pools_only" });
      return;
    }

    if (await hasOverlappingClosure(body.locationId, body.startDate, body.endDate, null)) {
      res.status(422).json({ error: "closure_overlap" });
      return;
    }

    const { inserted, autoMove } = await db.transaction(async (tx) => {
      const rows = await tx
        .insert(poolClosures)
        .values({
          locationId: body.locationId,
          startDate: body.startDate,
          endDate: body.endDate,
          ...(body.note !== undefined && { note: body.note }),
        })
        .returning();
      const insertedRow = rows[0]!;
      await tx.insert(coachAuditLog).values({
        coachId,
        actorId: coachId,
        action: "pool_closure_created",
        payload: {
          closureId: insertedRow.id,
          locationId: insertedRow.locationId,
          startDate: insertedRow.startDate,
          endDate: insertedRow.endDate,
          note: insertedRow.note,
        },
      });
      // Move every impacted lesson to the next-priority open pool in
      // the same transaction so audit, lesson update, email outbox and
      // the closure itself commit together.
      const autoMoveResult = await autoMoveLessonsForClosure({
        tx,
        closureId: insertedRow.id,
        locationId: insertedRow.locationId,
        startDate: insertedRow.startDate,
        endDate: insertedRow.endDate,
        actorId: coachId,
      });
      return { inserted: insertedRow, autoMove: autoMoveResult };
    });

    fanOutAutoMove(autoMove);

    const impactedLessons = await fetchPoolClosureImpactLessons(
      inserted.locationId,
      inserted.startDate,
      inserted.endDate,
    );

    const responseBody: PoolClosureMutationResponse & { autoMove?: EnginePoolAutoMoveResult } = {
      closure: mapPoolClosureRow(inserted),
      impactedLessons,
      autoMove,
    };
    res.status(201).json(responseBody);
  }),
);

coachAvailabilityRouter.patch(
  "/pool-closures/:id",
  validate({ params: PoolClosureIdParamsSchema, body: PatchPoolClosureBodySchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as PatchPoolClosureBody;
    const coachId = req.profile.id;

    const existingRows = await db
      .select()
      .from(poolClosures)
      .where(eq(poolClosures.id, id))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: "Pool closure not found" });
      return;
    }

    const nextStart = body.startDate ?? existing.startDate;
    const nextEnd = body.endDate ?? existing.endDate;
    if (nextEnd < nextStart) {
      res.status(422).json({ error: "end_date_before_start" });
      return;
    }

    if (
      (nextStart !== existing.startDate || nextEnd !== existing.endDate) &&
      (await hasOverlappingClosure(existing.locationId, nextStart, nextEnd, id))
    ) {
      res.status(422).json({ error: "closure_overlap" });
      return;
    }

    // Auto-move fires only when the edit covers NEW dates (startDate moved
     // earlier or endDate moved later). The engine is one-directional —
     // narrowing a closure never moves anything back, because selectAffected
     // Lessons only picks lessons still at the closed pool and earlier dates
     // either had their lessons already moved away or were never covered.
    const expandsCoverage =
      nextStart < existing.startDate || nextEnd > existing.endDate;

    const { updated, autoMove } = await db.transaction(async (tx) => {
      const rows = await tx
        .update(poolClosures)
        .set({
          ...(body.startDate !== undefined && { startDate: body.startDate }),
          ...(body.endDate !== undefined && { endDate: body.endDate }),
          ...(body.note !== undefined && { note: body.note }),
        })
        .where(eq(poolClosures.id, id))
        .returning();
      const next = rows[0]!;
      await tx.insert(coachAuditLog).values({
        coachId,
        actorId: coachId,
        action: "pool_closure_updated",
        payload: {
          closureId: next.id,
          locationId: next.locationId,
          previous: {
            startDate: existing.startDate,
            endDate: existing.endDate,
            note: existing.note,
          },
          next: {
            startDate: next.startDate,
            endDate: next.endDate,
            note: next.note,
          },
        },
      });
      const autoMoveResult = expandsCoverage
        ? await autoMoveLessonsForClosure({
            tx,
            closureId: next.id,
            locationId: next.locationId,
            startDate: next.startDate,
            endDate: next.endDate,
            actorId: coachId,
          })
        : null;
      return { updated: next, autoMove: autoMoveResult };
    });

    if (autoMove) fanOutAutoMove(autoMove);

    const impactedLessons = await fetchPoolClosureImpactLessons(
      updated.locationId,
      updated.startDate,
      updated.endDate,
    );

    const responseBody: PoolClosureMutationResponse & {
      autoMove?: EnginePoolAutoMoveResult;
    } = {
      closure: mapPoolClosureRow(updated),
      impactedLessons,
      ...(autoMove ? { autoMove } : {}),
    };
    res.json(responseBody);
  }),
);

coachAvailabilityRouter.delete(
  "/pool-closures/:id",
  validate({ params: PoolClosureIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const coachId = req.profile.id;

    const deleted = await db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(poolClosures)
        .where(eq(poolClosures.id, id))
        .limit(1);
      const existing = existingRows[0];
      if (!existing) return null;
      await tx.delete(poolClosures).where(eq(poolClosures.id, id));
      await tx.insert(coachAuditLog).values({
        coachId,
        actorId: coachId,
        action: "pool_closure_deleted",
        payload: {
          closureId: existing.id,
          locationId: existing.locationId,
          startDate: existing.startDate,
          endDate: existing.endDate,
          note: existing.note,
        },
      });
      return existing;
    });

    if (!deleted) {
      res.status(404).json({ error: "Pool closure not found" });
      return;
    }

    const responseBody: PoolClosureDeleteResponse = { id: deleted.id };
    res.json(responseBody);
  }),
);

// ── Yearly pool closures ─────────────────────────────────────────────────────

// Checks each pending/approved lesson at `locationId` against a yearly
// rule using the shared yearlyClosureCoversDate helper. The plan is
// explicit about the ~10-week booking horizon — iterating the rule
// against the calendar year would be busywork; checking each lesson's
// LA date is the direct approach.
async function fetchYearlyClosureImpactLessons(
  locationId: string,
  rule: { startMonth: number; startDay: number; endMonth: number; endDay: number },
): Promise<PoolClosureImpactLesson[]> {
  const lessonRows = await db
    .select({
      id: lessons.id,
      startsAt: lessons.startsAt,
      durationMinutes: lessons.durationMinutes,
      status: lessons.status,
      poolName: lessonLocations.name,
    })
    .from(lessons)
    .innerJoin(lessonLocations, eq(lessons.locationId, lessonLocations.id))
    .where(
      and(
        eq(lessons.locationId, locationId),
        inArray(lessons.status, ["pending", "approved"]),
        gt(lessons.startsAt, new Date()),
      ),
    );

  const inRange = lessonRows.filter((row) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(row.startsAt);
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
    const laDate = `${get("year")}-${get("month")}-${get("day")}`;
    return yearlyClosureCoversDate(rule, laDate);
  });

  if (inRange.length === 0) return [];

  const swimmerRows = await db
    .select({ lessonId: lessonSwimmers.lessonId, firstName: swimmers.firstName })
    .from(lessonSwimmers)
    .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
    .where(
      and(
        inArray(lessonSwimmers.lessonId, inRange.map((row) => row.id)),
        isNull(swimmers.archivedAt),
      ),
    );

  const firstNamesByLesson = new Map<string, string[]>();
  for (const row of swimmerRows) {
    const list = firstNamesByLesson.get(row.lessonId) ?? [];
    list.push(row.firstName);
    firstNamesByLesson.set(row.lessonId, list);
  }

  return inRange
    .map((row) => ({
      lessonId: row.id,
      startsAt: row.startsAt.toISOString(),
      durationMinutes: row.durationMinutes as 30 | 45 | 60,
      swimmerFirstNames: firstNamesByLesson.get(row.id) ?? [],
      poolName: row.poolName,
      status: row.status as "pending" | "approved",
    }))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

function mapYearlyClosureRow(row: typeof poolClosuresYearly.$inferSelect): PoolClosureYearly {
  return {
    id: row.id,
    locationId: row.locationId,
    startMonth: row.startMonth,
    startDay: row.startDay,
    endMonth: row.endMonth,
    endDay: row.endDay,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

const YearlyClosureIdParamsSchema = z.object({ id: z.string().uuid() });

coachAvailabilityRouter.get(
  "/pool-closures-yearly",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select()
      .from(poolClosuresYearly)
      .orderBy(asc(poolClosuresYearly.locationId), asc(poolClosuresYearly.startMonth), asc(poolClosuresYearly.startDay));
    res.json(rows.map(mapYearlyClosureRow));
  }),
);

coachAvailabilityRouter.post(
  "/pool-closures-yearly",
  validate({ body: CreatePoolClosureYearlyBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as CreatePoolClosureYearlyBody;
    const coachId = req.profile.id;

    const locationRows = await db
      .select({ id: lessonLocations.id, householdId: lessonLocations.householdId })
      .from(lessonLocations)
      .where(eq(lessonLocations.id, body.locationId))
      .limit(1);
    const location = locationRows[0];
    if (!location) {
      res.status(404).json({ error: "Location not found" });
      return;
    }
    if (location.householdId !== null) {
      res.status(422).json({ error: "pool_closures_yearly_shared_pools_only" });
      return;
    }

    const { created, autoMove } = await db.transaction(async (tx) => {
      const rows = await tx
        .insert(poolClosuresYearly)
        .values({
          locationId: body.locationId,
          startMonth: body.startMonth,
          startDay: body.startDay,
          endMonth: body.endMonth,
          endDay: body.endDay,
          note: body.note ?? null,
        })
        .returning();
      const row = rows[0]!;
      await tx.insert(coachAuditLog).values({
        coachId,
        actorId: coachId,
        action: "pool_closure_yearly_created",
        payload: {
          closureId: row.id,
          locationId: row.locationId,
          startMonth: row.startMonth,
          startDay: row.startDay,
          endMonth: row.endMonth,
          endDay: row.endDay,
          note: row.note,
        },
      });
      const autoMoveResult = await autoMoveLessonsForYearlyClosure({
        tx,
        closureYearlyId: row.id,
        locationId: row.locationId,
        rule: {
          startMonth: row.startMonth,
          startDay: row.startDay,
          endMonth: row.endMonth,
          endDay: row.endDay,
        },
        actorId: coachId,
      });
      return { created: row, autoMove: autoMoveResult };
    });

    fanOutAutoMove(autoMove);

    const impactedLessons = await fetchYearlyClosureImpactLessons(created.locationId, {
      startMonth: created.startMonth,
      startDay: created.startDay,
      endMonth: created.endMonth,
      endDay: created.endDay,
    });

    const responseBody: PoolClosureYearlyMutationResponse & { autoMove?: EnginePoolAutoMoveResult } = {
      closure: mapYearlyClosureRow(created),
      impactedLessons,
      autoMove,
    };
    res.status(201).json(responseBody);
  }),
);

coachAvailabilityRouter.patch(
  "/pool-closures-yearly/:id",
  validate({ params: YearlyClosureIdParamsSchema, body: PatchPoolClosureYearlyBodySchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as PatchPoolClosureYearlyBody;
    const coachId = req.profile.id;

    const result = await db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(poolClosuresYearly)
        .where(eq(poolClosuresYearly.id, id))
        .limit(1);
      const existing = existingRows[0];
      if (!existing) return null;

      const nextValues = {
        ...(body.startMonth !== undefined && { startMonth: body.startMonth }),
        ...(body.startDay !== undefined && { startDay: body.startDay }),
        ...(body.endMonth !== undefined && { endMonth: body.endMonth }),
        ...(body.endDay !== undefined && { endDay: body.endDay }),
        ...(body.note !== undefined && { note: body.note }),
      };
      const rows = Object.keys(nextValues).length === 0
        ? [existing]
        : await tx
            .update(poolClosuresYearly)
            .set(nextValues)
            .where(eq(poolClosuresYearly.id, id))
            .returning();

      await tx.insert(coachAuditLog).values({
        coachId,
        actorId: coachId,
        action: "pool_closure_yearly_updated",
        payload: {
          closureId: existing.id,
          locationId: existing.locationId,
          before: {
            startMonth: existing.startMonth,
            startDay: existing.startDay,
            endMonth: existing.endMonth,
            endDay: existing.endDay,
            note: existing.note,
          },
          after: {
            startMonth: rows[0]!.startMonth,
            startDay: rows[0]!.startDay,
            endMonth: rows[0]!.endMonth,
            endDay: rows[0]!.endDay,
            note: rows[0]!.note,
          },
        },
      });

      // Yearly rules can wrap the new year, and comparing "new covers a
      // date old didn't" against two four-field rules is fiddly. Always
      // run auto-move when any date field changed and let the engine be
      // the arbiter: it only picks lessons still at the closed pool, so
      // narrowing is a no-op and expansion catches the new dates.
      const dateFieldsChanged =
        body.startMonth !== undefined ||
        body.startDay !== undefined ||
        body.endMonth !== undefined ||
        body.endDay !== undefined;
      const next = rows[0]!;
      const autoMoveResult = dateFieldsChanged
        ? await autoMoveLessonsForYearlyClosure({
            tx,
            closureYearlyId: next.id,
            locationId: next.locationId,
            rule: {
              startMonth: next.startMonth,
              startDay: next.startDay,
              endMonth: next.endMonth,
              endDay: next.endDay,
            },
            actorId: coachId,
          })
        : null;
      return { updated: next, autoMove: autoMoveResult };
    });

    if (!result) {
      res.status(404).json({ error: "Yearly closure not found" });
      return;
    }

    if (result.autoMove) fanOutAutoMove(result.autoMove);

    const impactedLessons = await fetchYearlyClosureImpactLessons(result.updated.locationId, {
      startMonth: result.updated.startMonth,
      startDay: result.updated.startDay,
      endMonth: result.updated.endMonth,
      endDay: result.updated.endDay,
    });

    const responseBody: PoolClosureYearlyMutationResponse & {
      autoMove?: EnginePoolAutoMoveResult;
    } = {
      closure: mapYearlyClosureRow(result.updated),
      impactedLessons,
      ...(result.autoMove ? { autoMove: result.autoMove } : {}),
    };
    res.json(responseBody);
  }),
);

coachAvailabilityRouter.delete(
  "/pool-closures-yearly/:id",
  validate({ params: YearlyClosureIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const coachId = req.profile.id;

    const deleted = await db.transaction(async (tx) => {
      const existingRows = await tx
        .select()
        .from(poolClosuresYearly)
        .where(eq(poolClosuresYearly.id, id))
        .limit(1);
      const existing = existingRows[0];
      if (!existing) return null;
      await tx.delete(poolClosuresYearly).where(eq(poolClosuresYearly.id, id));
      await tx.insert(coachAuditLog).values({
        coachId,
        actorId: coachId,
        action: "pool_closure_yearly_deleted",
        payload: {
          closureId: existing.id,
          locationId: existing.locationId,
          startMonth: existing.startMonth,
          startDay: existing.startDay,
          endMonth: existing.endMonth,
          endDay: existing.endDay,
          note: existing.note,
        },
      });
      return existing;
    });

    if (!deleted) {
      res.status(404).json({ error: "Yearly closure not found" });
      return;
    }

    res.json({});
  }),
);

// ── Bulk pool reorder ────────────────────────────────────────────────────────

// PATCH /coach/locations/order — the Pools page sends the entire ordered
// list of shared pool ids. The server rewrites priority = index + 1 in a
// single transaction so there are never ties or gaps. Rejects on any id
// that isn't a known shared pool so a stale client page can't scramble
// the order.
coachAvailabilityRouter.patch(
  "/locations/order",
  validate({ body: PatchLocationsOrderBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as PatchLocationsOrderBody;
    const coachId = req.profile.id;

    const updated = await db.transaction(async (tx) => {
      const sharedRows = await tx
        .select({ id: lessonLocations.id })
        .from(lessonLocations)
        .where(isNull(lessonLocations.householdId));
      const sharedIds = new Set(sharedRows.map((row) => row.id));

      // Every id the client sent must be a shared pool; and the client
      // must have sent every shared pool. Prevents a race where a new
      // pool was added between page load and save from silently
      // demoting it below the last reordered id.
      if (body.orderedIds.length !== sharedIds.size) {
        return { ok: false as const, reason: "incomplete_order" };
      }
      for (const id of body.orderedIds) {
        if (!sharedIds.has(id)) {
          return { ok: false as const, reason: "unknown_location" };
        }
      }

      for (let index = 0; index < body.orderedIds.length; index += 1) {
        const id = body.orderedIds[index]!;
        await tx
          .update(lessonLocations)
          .set({ priority: index + 1 })
          .where(eq(lessonLocations.id, id));
      }

      await tx.insert(coachAuditLog).values({
        coachId,
        actorId: coachId,
        action: "pool_priority_reordered",
        payload: { orderedIds: body.orderedIds },
      });

      return { ok: true as const };
    });

    if (!updated.ok) {
      res.status(422).json({ error: updated.reason });
      return;
    }

    const rows = await db
      .select()
      .from(lessonLocations)
      .where(isNull(lessonLocations.householdId))
      .orderBy(asc(lessonLocations.priority), asc(lessonLocations.createdAt));
    const responseBody: LessonLocation[] = rows.map((row) => ({
      id: row.id,
      name: row.name,
      address: row.address,
      city: row.city,
      state: row.state,
      zip: row.zip,
      isHomePool: false,
      isActive: row.isActive,
      priority: row.priority,
      isDefaultHomePool: false,
      approvalStatus: row.approvalStatus,
      approvalReason: row.approvalReason,
      driveTimeFailedAt: row.driveTimeFailedAt?.toISOString() ?? null,
    }));
    res.json(responseBody);
  }),
);

