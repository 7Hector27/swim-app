import { type RequestHandler, Router } from "express";
import { and, asc, count, desc, eq, gt, inArray, lt, max, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import type {
  AvailableSlot,
  AvailableSlotsQuery,
  BatchCancelRemainingResponse,
  BatchPreviewBody,
  BatchPreviewResponse,
  BatchSubmitBody,
  BatchSubmitSuccessResponse,
  CoachBookingWarnings,
  CoachCreateLessonWarningsResponse,
  CreateLessonBody,
  DayAvailability,
  DayState,
  HouseholdRole,
  CancelLessonResponse,
  LessonResponse,
  LessonSwimmer,
  MonthAvailabilityResponse,
  RangeAvailabilityQuery,
  UpdateLessonBody,
  UpcomingLesson,
  UpcomingLessonsQuery,
  UpcomingLessonsResponse,
  WeekAvailabilityResponse,
  WeekDayAvailability,
} from "@swim-app/shared";
import {
  AvailableSlotsQuerySchema,
  BATCH_LESSON_MAX,
  BatchPreviewBodySchema,
  BatchSubmitBodySchema,
  CreateLessonBodySchema,
  IdParamsSchema,
  HOUSEHOLD_ROLE_RANK,
  RangeAvailabilityQuerySchema,
  UpdateLessonBodySchema,
  UpcomingLessonsQuerySchema,
  bookingWindowEnd,
  isAfterBookingWindow,
  isParentBookableLength,
  maxRecurringWeeksInWindow,
  MIN_RECURRING_WEEKS,
  priceForLesson,
  yearlyClosureCoversDate,
  type LessonDurationMinutes,
  type SwimmerCount,
} from "@swim-app/shared";
import { db } from "../db/client";
import { requireLiveLessonFields, requireLiveLocationId } from "../db/liveLesson";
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
import { requireUser } from "../middleware/requireUser";
import { requireParent } from "../middleware/requireParent";
import { requireCurrentPolicyAcceptance } from "../middleware/requireCurrentPolicyAcceptance";
import { requireHouseholdMember } from "../middleware/requireHouseholdMember";
import { requireHouseholdRole } from "../middleware/requireHouseholdRole";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import { bookingLimiter, previewLimiter } from "../middleware/bookingRateLimit";
import { classifyDaySlots, computeAvailableSlots, diagnoseSlotRejection, getDateInLA, getISODayOfWeek } from "../lib/slots";
import {
  fetchPoolClosures,
  fetchPoolClosuresYearly,
  selectClosuresForLocation,
  selectYearlyClosuresForLocation,
  type PoolClosureForSlots,
  type PoolClosureYearlyForSlots,
} from "../lib/availabilityQueries";
import { closureCoversDate } from "@swim-app/shared";
import {
  assertBatchHouseholdAndSwimmers,
  previewBatch,
  resolveFinalCandidates,
  submitBatch,
} from "../lib/batchBooking";
import { isUnapprovedHomePool } from "../lib/homePoolApproval";
import { arePoolsStillBookable, lockHomePoolsForBooking } from "../lib/homePoolLessons";
import { checkCoachRescheduleOverride } from "../lib/coachRescheduleOverride";
import { LESSON_CHANGED, lockLessons, lockUnchangedLesson } from "../lib/lockLesson";
import { effectiveHours } from "../lib/effectiveHours";
import { breaksShortLessonRule, findParentLessonRuleViolation } from "../lib/parentLessonRules";
import { nowUtc as getNowUtc } from "../lib/clock";
import { mapConfigRow, mapSeasonRow, mapOverrideRow } from "../lib/availabilityMappers";
import {
  needsApproval,
  notifyBookingCreated,
  notifyCoachOfBatchChange,
  notifyCoachOfChange,
  queueCoachNotificationSend,
} from "../lib/lessonApproval";
import { syncLessonToGoogle } from "../services/googleCalendarSync";
import { loadEmailLocations } from "../services/emails/lessonLocations";
import { enqueueLessonEmail } from "../services/emails/outbox";
import { sendLessonEmailOutboxRow } from "../services/emails/sender";
import { buildIcs } from "../services/emails/ics";
import { buildDeepLink } from "../services/emails/format";
import { buildCalendarTokenForLessons } from "../lib/calendarToken";
import { getEnv } from "../lib/env";
import {
  applyLedgerEntry,
  getHouseholdBalance,
  getLessonOutstandingChargeCents,
  refundLessonCharge,
  refundLessonsForStatusChange,
} from "../services/balance";
import type { BatchEmailLesson, BatchEmailPayload } from "../services/emails/batchTypes";
import { areSwimmersStillActive, isActiveSwimmer } from "../db/queries";

export const lessonsRouter = Router();

// Allows parent and coach; rejects any other role (e.g. teen) before the handler runs.
const requireParentOrCoach: RequestHandler = (req, res, next) => {
  const role = req.profile.role;
  if (role !== "parent" && role !== "coach") {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  next();
};

lessonsRouter.use(requireUser);

// Past-lessons cursor: opaque base64url of `<iso-startsAt>|<lessonId>`.
// Only the past filter uses it; upcoming stays on the pre-existing offset
// contract. Matches the (startsAt desc, id desc) ordering below so a cursor
// from the previous page lands on the next strictly-older row.
interface PastLessonsCursor {
  startsAt: string;
  id: string;
}

function encodePastCursor(cursor: PastLessonsCursor): string {
  return Buffer.from(`${cursor.startsAt}|${cursor.id}`, "utf8").toString("base64url");
}

function decodePastCursor(raw: string): PastLessonsCursor | null {
  try {
    const decoded = Buffer.from(raw, "base64url").toString("utf8");
    const pipe = decoded.indexOf("|");
    if (pipe <= 0) return null;
    const startsAt = decoded.slice(0, pipe);
    const id = decoded.slice(pipe + 1);
    if (Number.isNaN(Date.parse(startsAt)) || !z.string().uuid().safeParse(id).success) {
      return null;
    }
    return { startsAt, id };
  } catch {
    return null;
  }
}

// ── GET /lessons ──────────────────────────────────────────────────────────────

lessonsRouter.get(
  "/",
  requireParent,
  requireHouseholdMember,
  validate({ query: UpcomingLessonsQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as UpcomingLessonsQuery;
    const { householdId } = req;
    const now = new Date();
    const filter = query.filter ?? "upcoming";
    const limit = query.limit ?? 20;
    const offset = query.offset ?? 0;
    // Past-filter cursor: `<iso-startsAt>|<lessonId>`. Only honored for
    // filter=past so the upcoming (offset-paginated) dashboard list stays
    // on its existing contract.
    const pastCursor =
      filter === "past" && typeof query.cursor === "string"
        ? decodePastCursor(query.cursor)
        : null;
    if (filter === "past" && query.cursor !== undefined && pastCursor === null) {
      res.status(422).json({ error: "invalid_cursor" });
      return;
    }

    // Past means over, or never going to happen: a canceled, declined or expired
    // lesson goes there right away, even if its time is still ahead.
    const isPastLesson = or(
      inArray(lessons.status, ["canceled", "declined", "expired"]),
      sql`${lessons.startsAt} + ${lessons.durationMinutes} * interval '1 minute' <= ${now.toISOString()}::timestamptz`,
    );

    const selectShape = {
      id: lessons.id,
      locationId: lessons.locationId,
      locationName: lessonLocations.name,
      locationAddress: lessonLocations.address,
      locationCity: lessonLocations.city,
      locationState: lessonLocations.state,
      locationZip: lessonLocations.zip,
      locationHouseholdId: lessonLocations.householdId,
      startsAt: lessons.startsAt,
      durationMinutes: lessons.durationMinutes,
      type: lessons.type,
      status: lessons.status,
      expiresAt: lessons.expiresAt,
      approvedAt: lessons.approvedAt,
      declinedAt: lessons.declinedAt,
      declineReason: lessons.declineReason,
      movedAt: lessons.movedAt,
      previousStartsAt: lessons.previousStartsAt,
      createdAt: lessons.createdAt,
      batchId: lessons.batchId,
      batchMode: bookingBatches.mode,
    };

    const filterCondition = filter === "past"
      ? and(
          eq(lessons.householdId, householdId),
          isPastLesson,
          pastCursor
            ? or(
                lt(lessons.startsAt, new Date(pastCursor.startsAt)),
                and(
                  eq(lessons.startsAt, new Date(pastCursor.startsAt)),
                  lt(lessons.id, pastCursor.id),
                ),
              )
            : undefined,
        )
      : and(
          eq(lessons.householdId, householdId),
          inArray(lessons.status, ["pending", "approved"]),
          sql`${lessons.startsAt} + ${lessons.durationMinutes} * interval '1 minute' > ${now.toISOString()}::timestamptz`,
        );

    // Count condition omits the cursor so `total` stays stable across pages.
    const countCondition = filter === "past"
      ? and(
          eq(lessons.householdId, householdId),
          isPastLesson,
        )
      : filterCondition;

    const [rawLessonRows, countRows] = await Promise.all([
      filter === "past"
        ? db
            .select(selectShape)
            .from(lessons)
            .innerJoin(lessonLocations, eq(lessons.locationId, lessonLocations.id))
            .leftJoin(bookingBatches, eq(lessons.batchId, bookingBatches.id))
            .where(filterCondition)
            .orderBy(desc(lessons.startsAt), desc(lessons.id))
            // When a cursor is supplied we page strictly off it; the +1
            // detects whether there is another page without a separate count.
            .limit(pastCursor ? limit + 1 : limit)
            .offset(pastCursor ? 0 : offset)
        : db
            .select(selectShape)
            .from(lessons)
            .innerJoin(lessonLocations, eq(lessons.locationId, lessonLocations.id))
            .leftJoin(bookingBatches, eq(lessons.batchId, bookingBatches.id))
            .where(filterCondition)
            .orderBy(asc(lessons.startsAt), asc(lessons.id))
            .limit(limit)
            .offset(offset),
      // Count query omits the lessonLocations + bookingBatches joins because
      // filterCondition only references columns on `lessons`. If the filter
      // ever starts referencing joined columns, add the matching joins here.
      db.select({ count: count() }).from(lessons).where(countCondition),
    ]);
    // When paging past lessons by cursor we fetch limit+1 so we know whether
    // another page exists without a count. Trim the sentinel before serializing.
    const trimmedRawRows =
      filter === "past" && pastCursor && rawLessonRows.length > limit
        ? rawLessonRows.slice(0, limit)
        : rawLessonRows;
    const hasMorePastRows =
      filter === "past" && pastCursor
        ? rawLessonRows.length > limit
        : false;
    // INNER JOIN on lessonLocations means locationId is non-null at runtime;
    // narrow per ADR 034.
    const lessonRows = trimmedRawRows.map(requireLiveLocationId);

    const lessonIds = lessonRows.map((row) => row.id);

    const swimmerRows =
      lessonIds.length > 0
        ? await db
            .select({
              lessonId: lessonSwimmers.lessonId,
              swimmerId: lessonSwimmers.swimmerId,
              firstName: swimmers.firstName,
              lastName: swimmers.lastName,
            })
            .from(lessonSwimmers)
            .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
            .where(inArray(lessonSwimmers.lessonId, lessonIds))
        : [];

    const swimmersByLesson = new Map<string, LessonSwimmer[]>();
    for (const row of swimmerRows) {
      const list = swimmersByLesson.get(row.lessonId) ?? [];
      list.push({ swimmerId: row.swimmerId, firstName: row.firstName, lastName: row.lastName });
      swimmersByLesson.set(row.lessonId, list);
    }

    const items: UpcomingLesson[] = lessonRows.map((row) => ({
      id: row.id,
      locationId: row.locationId,
      locationName: row.locationName,
      isHomePool: row.locationHouseholdId !== null,
      locationAddress: row.locationAddress,
      locationCity: row.locationCity,
      locationState: row.locationState,
      locationZip: row.locationZip,
      startsAt: row.startsAt.toISOString(),
      durationMinutes: row.durationMinutes as 30 | 45 | 60,
      type: row.type,
      status: row.status,
      swimmers: swimmersByLesson.get(row.id) ?? [],
      expiresAt: row.expiresAt?.toISOString() ?? null,
      approvedAt: row.approvedAt?.toISOString() ?? null,
      declinedAt: row.declinedAt?.toISOString() ?? null,
      declineReason: row.declineReason ?? null,
      movedAt: row.movedAt?.toISOString() ?? null,
      previousStartsAt: row.previousStartsAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      batchId: row.batchId,
      batchMode:
        row.batchMode === "manual" || row.batchMode === "weekly" ? row.batchMode : null,
    }));

    // Past filter emits a cursor so the dashboard list can page through
    // older lessons without repeating the ones it already has.
    let nextCursor: string | null | undefined;
    if (filter === "past") {
      if (pastCursor) {
        const last = lessonRows[lessonRows.length - 1];
        nextCursor = hasMorePastRows && last
          ? encodePastCursor({ startsAt: last.startsAt.toISOString(), id: last.id })
          : null;
      } else {
        // First page: emit a cursor when the page is "full" (we don't know
        // the total cheaply enough to decide here, so trust `total`).
        const total = Number(countRows[0]?.count ?? 0);
        const last = lessonRows[lessonRows.length - 1];
        nextCursor = last && total > lessonRows.length
          ? encodePastCursor({ startsAt: last.startsAt.toISOString(), id: last.id })
          : null;
      }
    }

    const body: UpcomingLessonsResponse = {
      items,
      total: Number(countRows[0]?.count ?? 0),
      ...(filter === "past" && { nextCursor: nextCursor ?? null }),
    };

    res.json(body);
  }),
);

// ── GET /lessons/available-slots ──────────────────────────────────────────────

lessonsRouter.get(
  "/available-slots",
  validate({ query: AvailableSlotsQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as AvailableSlotsQuery;

    // Verify the location exists. If it is a home pool (householdId non-null),
    // coaches may query any; parents may only query their own household's pool.
    const locationCheckRows = await db
      .select({ id: lessonLocations.id, householdId: lessonLocations.householdId })
      .from(lessonLocations)
      .where(and(eq(lessonLocations.id, query.locationId), eq(lessonLocations.isActive, true)))
      .limit(1);

    const checkedLocation = locationCheckRows[0];
    if (!checkedLocation) {
      res.status(404).json({ error: "Location not found" });
      return;
    }

    if (checkedLocation.householdId !== null && req.profile.role !== "coach") {
      const memberRows = await db
        .select({ householdId: householdMembers.householdId })
        .from(householdMembers)
        .where(eq(householdMembers.profileId, req.profile.id))
        .limit(1);
      if (memberRows[0]?.householdId !== checkedLocation.householdId) {
        res.status(404).json({ error: "Location not found" });
        return;
      }
    }

    const [configRows, blockedRows, bufferRows, existingLessonRows, seasonRows, overrideRows, closureRows, yearlyClosureRows] =
      await Promise.all([
        db.select().from(availabilityConfig).limit(1),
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
          // Live pending/approved lessons always have locationId populated —
          // narrow per ADR 034.
          .then((rows) => rows.map(requireLiveLocationId)),
        db.select().from(availabilitySeasons),
        db.select().from(availabilityOverrides),
        fetchPoolClosures(),
        fetchPoolClosuresYearly(),
      ]);

    const config = configRows[0];
    if (!config) {
      res.status(503).json({ error: "Availability config not found" });
      return;
    }

    // The min-advance notice window is parent-only. Coaches may skip it by
    // passing coachBypassNotice=true; parents passing the flag are ignored.
    const skipMinAdvance =
      req.profile.role === "coach" && query.coachBypassNotice === "true";

    const slots = computeAvailableSlots({
      date: query.date,
      durationMinutes: query.durationMinutes,
      locationId: query.locationId,
      existingLessons: existingLessonRows.map((row) => ({
        startsAt: row.startsAt,
        durationMinutes: row.durationMinutes,
        locationId: row.locationId,
      })),
      blockedTimes: blockedRows.map((row) => ({
        startsAt: row.startsAt,
        endsAt: row.endsAt,
        locationId: row.locationId,
      })),
      poolClosures: selectClosuresForLocation(closureRows, query.locationId),
      yearlyClosures: selectYearlyClosuresForLocation(yearlyClosureRows, query.locationId),
      driveTimes: bufferRows.map((row) => ({
        fromLocationId: row.fromLocationId,
        toLocationId: row.toLocationId,
        minutes: row.minutes,
        source: row.source,
      })),
      config: mapConfigRow(config),
      seasons: seasonRows.map(mapSeasonRow),
      overrides: overrideRows.map(mapOverrideRow),
      gcalBusyTimes: [],
      nowUtc: getNowUtc(),
      skipMinAdvance,
    });

    const body: AvailableSlot[] = slots.map((slot) => ({
      startsAt: slot.startsAt.toISOString(),
    }));

    res.json(body);
  }),
);

// ── GET /lessons/available-range ──────────────────────────────────────────────

lessonsRouter.get(
  "/available-range",
  requireParentOrCoach,
  validate({ query: RangeAvailabilityQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as RangeAvailabilityQuery;
    const isCoach = req.profile.role === "coach";

    const locationCheckRows = await db
      .select({ id: lessonLocations.id, householdId: lessonLocations.householdId })
      .from(lessonLocations)
      .where(and(eq(lessonLocations.id, query.locationId), eq(lessonLocations.isActive, true)))
      .limit(1);

    const checkedLocation = locationCheckRows[0];
    if (!checkedLocation) {
      res.status(404).json({ error: "Location not found" });
      return;
    }

    let callerHouseholdId: string | null = null;
    if (!isCoach) {
      const memberRows = await db
        .select({ householdId: householdMembers.householdId })
        .from(householdMembers)
        .where(eq(householdMembers.profileId, req.profile.id))
        .limit(1);
      callerHouseholdId = memberRows[0]?.householdId ?? null;

      if (checkedLocation.householdId !== null && callerHouseholdId !== checkedLocation.householdId) {
        res.status(404).json({ error: "Location not found" });
        return;
      }
    }

    const days = getRangeDays(query.view, query.date);

    const [configRows, blockedRows, bufferRows, existingLessonRows, seasonRows, overrideRows, closureRows, yearlyClosureRows] =
      await Promise.all([
        db.select().from(availabilityConfig).limit(1),
        db.select().from(blockedTimes),
        db.select().from(poolDriveTimes),
        db
          .select({
            id: lessons.id,
            householdId: lessons.householdId,
            startsAt: lessons.startsAt,
            durationMinutes: lessons.durationMinutes,
            locationId: lessons.locationId,
          })
          .from(lessons)
          .where(inArray(lessons.status, ["pending", "approved"]))
          // Live pending/approved lessons — narrow per ADR 034.
          .then((rows) => rows.map(requireLiveLessonFields)),
        db.select().from(availabilitySeasons),
        db.select().from(availabilityOverrides),
        fetchPoolClosures(),
        fetchPoolClosuresYearly(),
      ]);

    const config = configRows[0];
    if (!config) {
      res.status(503).json({ error: "Availability config not found" });
      return;
    }

    const seasons = seasonRows.map(mapSeasonRow);
    const overrides = overrideRows.map(mapOverrideRow);

    let filteredLessons = existingLessonRows;
    if (query.excludeLessonId !== undefined) {
      const excluded = existingLessonRows.find((lesson) => lesson.id === query.excludeLessonId);
      if (excluded !== undefined) {
        const callerOwns = isCoach || excluded.householdId === callerHouseholdId;
        if (callerOwns) {
          filteredLessons = existingLessonRows.filter((lesson) => lesson.id !== query.excludeLessonId);
        }
      }
    }

    let approvalRequired: boolean;
    if (isCoach) {
      approvalRequired = false;
    } else if (callerHouseholdId !== null) {
      approvalRequired = await needsApproval(callerHouseholdId, query.locationId, db);
    } else {
      approvalRequired = true;
    }

    const nowUtc = getNowUtc();
    const todayDateLA = getDateInLA(nowUtc);
    const maxAdvanceDateLA = bookingWindowEnd(nowUtc, config.bookingMaxAdvanceWeeks);

    // Coach-only: skip the min-advance notice-window filter. A parent passing
    // the flag is ignored and still sees the normal rule applied.
    const skipMinAdvance = isCoach && query.coachBypassNotice === "true";

    const closuresForLocation: PoolClosureForSlots[] = closureRows.filter(
      (closure) => closure.locationId === query.locationId,
    );
    const poolClosuresForEngine = closuresForLocation.map((closure) => ({
      startDate: closure.startDate,
      endDate: closure.endDate,
    }));
    const yearlyClosuresForLocation: PoolClosureYearlyForSlots[] = yearlyClosureRows.filter(
      (rule) => rule.locationId === query.locationId,
    );
    const yearlyClosuresForEngine = yearlyClosuresForLocation.map((rule) => ({
      startMonth: rule.startMonth,
      startDay: rule.startDay,
      endMonth: rule.endMonth,
      endDay: rule.endDay,
    }));

    // Returns the first closure (by start date) that covers `date` at the
    // queried pool, or null. The client renders "Pool closed" plus the note
    // when a closure is present; multiple overlapping closures are a coach
    // error that would still render correctly from the first hit.
    function closureForDate(
      date: string,
    ): { note: string | null } | null {
      const hit = closuresForLocation.find((closure) =>
        closureCoversDate({ startDate: closure.startDate, endDate: closure.endDate }, date),
      );
      return hit ? { note: hit.note } : null;
    }

    const sharedClassifyParams = {
      locationId: query.locationId,
      durationMinutes: query.durationMinutes,
      existingLessons: filteredLessons.map((row) => ({
        startsAt: row.startsAt,
        durationMinutes: row.durationMinutes,
        locationId: row.locationId,
      })),
      blockedTimes: blockedRows.map((row) => ({ startsAt: row.startsAt, endsAt: row.endsAt, locationId: row.locationId })),
      poolClosures: poolClosuresForEngine,
      yearlyClosures: yearlyClosuresForEngine,
      driveTimes: bufferRows.map((row) => ({
        fromLocationId: row.fromLocationId,
        toLocationId: row.toLocationId,
        minutes: row.minutes,
        source: row.source,
      })),
      config: mapConfigRow(config),
      seasons,
      overrides,
      gcalBusyTimes: [],
      nowUtc,
      skipMinAdvance,
    };

    if (query.view === "week") {
      const responseDays: WeekDayAvailability[] = days.map((date: string) => {
        const closure = closureForDate(date);
        const windows = effectiveHours(date, seasons, overrides, config);
        const dayState = computeDayState(date, windows.length > 0, todayDateLA, maxAdvanceDateLA);
        if (dayState !== "open") {
          return {
            date,
            dayState,
            openCount: 0,
            totalCount: 0,
            teachingWindows: [],
            slots: [],
            ...(closure !== null && { poolClosure: closure }),
          };
        }
        const slots = classifyDaySlots({ ...sharedClassifyParams, date });
        return {
          date,
          dayState: "open" as const,
          openCount: slots.filter((slot) => slot.state === "available").length,
          totalCount: slots.length,
          teachingWindows: windows,
          slots,
          ...(closure !== null && { poolClosure: closure }),
        };
      });
      const body: WeekAvailabilityResponse = {
        needsApproval: approvalRequired,
        days: responseDays,
        maxDailyLessonMinutes: config.maxDailyLessonMinutes,
        bookingMaxAdvanceWeeks: config.bookingMaxAdvanceWeeks,
        bookingMinAdvanceHours: config.bookingMinAdvanceHours,
      };
      res.json(body);
    } else {
      const responseDays: DayAvailability[] = days.map((date: string) => {
        const closure = closureForDate(date);
        const windows = effectiveHours(date, seasons, overrides, config);
        const dayState = computeDayState(date, windows.length > 0, todayDateLA, maxAdvanceDateLA);
        if (dayState !== "open") {
          return {
            date,
            dayState,
            openCount: 0,
            totalCount: 0,
            teachingWindows: [],
            ...(closure !== null && { poolClosure: closure }),
          };
        }
        const slots = classifyDaySlots({ ...sharedClassifyParams, date });
        return {
          date,
          dayState: "open" as const,
          openCount: slots.filter((slot) => slot.state === "available").length,
          totalCount: slots.length,
          teachingWindows: windows,
          ...(closure !== null && { poolClosure: closure }),
        };
      });
      const body: MonthAvailabilityResponse = {
        needsApproval: approvalRequired,
        days: responseDays,
        maxDailyLessonMinutes: config.maxDailyLessonMinutes,
        bookingMaxAdvanceWeeks: config.bookingMaxAdvanceWeeks,
        bookingMinAdvanceHours: config.bookingMinAdvanceHours,
      };
      res.json(body);
    }
  }),
);

// ── POST /lessons ─────────────────────────────────────────────────────────────

lessonsRouter.post(
  "/",
  requireParent,
  requireHouseholdMember,
  requireHouseholdRole("manager"),
  // ADR 036 Phase 8 Part B Stop 3 piece 3: 409 policy_acceptance_required
  // when any tracked policy's version is ahead of the parent's latest
  // acceptance. Runs after requireHouseholdRole so a non-manager inside
  // the family still gets the correct 403 before we go to the DB for
  // the acceptance snapshot.
  requireCurrentPolicyAcceptance,
  bookingLimiter,
  validate({ body: CreateLessonBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as CreateLessonBody;
    const { householdId } = req;
    const profileId = req.profile.id;

    const startsAt = new Date(body.startsAt);
    const nowUtc = getNowUtc();

    // ── Validate location access ──────────────────────────────────────────────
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
      res.status(422).json({ error: "pool_unavailable" });
      return;
    }

    if (location.householdId !== null && location.householdId !== householdId) {
      res.status(403).json({ error: "not_your_home_pool" });
      return;
    }

    if (isUnapprovedHomePool(location)) {
      res.status(422).json({ error: "home_pool_not_approved" });
      return;
    }

    // ── Validate swimmers ─────────────────────────────────────────────────────
    const swimmerRows = await db
      .select({
        id: swimmers.id,
        householdId: swimmers.householdId,
        birthDate: swimmers.birthDate,
      })
      .from(swimmers)
      .where(and(isActiveSwimmer, inArray(swimmers.id, body.swimmerIds)));

    if (swimmerRows.length !== body.swimmerIds.length) {
      res.status(422).json({ error: "swimmer_removed" });
      return;
    }

    if (swimmerRows.some((swimmer) => swimmer.householdId !== householdId)) {
      res.status(422).json({ error: "All swimmers must belong to your household" });
      return;
    }

    const birthDateById = new Map(
      swimmerRows.map((swimmer) => [swimmer.id, swimmer.birthDate]),
    );
    if (
      breaksShortLessonRule(
        { startsAt, durationMinutes: body.durationMinutes, swimmerIds: body.swimmerIds },
        birthDateById,
      )
    ) {
      res.status(422).json({ error: "swimmer_needs_short_lesson" });
      return;
    }

    // ── Derive the Los Angeles calendar date of the slot ─────────────────────
    const laDateParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(startsAt);
    const getPart = (type: string) =>
      laDateParts.find((p) => p.type === type)?.value ?? "";
    const laDateStr = `${getPart("year")}-${getPart("month")}-${getPart("day")}`;

    // ── Fetch availability config, seasons, overrides ─────────────────────────
    const [configRows, seasonRows, overrideRows] = await Promise.all([
      db.select().from(availabilityConfig).limit(1),
      db.select().from(availabilitySeasons),
      db.select().from(availabilityOverrides),
    ]);

    const config = configRows[0];
    if (!config) {
      res.status(503).json({ error: "Availability config not found" });
      return;
    }

    const seasons = seasonRows.map(mapSeasonRow);
    const overrides = overrideRows.map(mapOverrideRow);

    // ── Booking window validation (pre-lock) ──────────────────────────────────

    if (effectiveHours(laDateStr, seasons, overrides, config).length === 0) {
      res.status(422).json({ error: "not_a_lesson_day" });
      return;
    }

    const minMs = nowUtc.getTime() + config.bookingMinAdvanceHours * 60 * 60 * 1000;

    if (startsAt.getTime() < minMs) {
      res.status(422).json({ error: "too_soon", bookingMinAdvanceHours: config.bookingMinAdvanceHours });
      return;
    }
    if (isAfterBookingWindow(startsAt, nowUtc, config.bookingMaxAdvanceWeeks)) {
      res.status(422).json({ error: "too_far" });
      return;
    }

    // swimmerIds is capped at 4 by CreateLessonBodySchema; durationMinutes
    // is validated against LESSON_DURATION_MINUTES. The casts are safe at
    // the schema boundary. The effective count for *pricing* is computed
    // inside the tx below once we've loaded the household's billing flags
    // (ADR 043): always_charge_one_kid_rate collapses it to 1.
    const swimmerCount = body.swimmerIds.length as SwimmerCount;
    const durationMinutes = body.durationMinutes as LessonDurationMinutes;

    // ── Transact: advisory lock → re-validate slot → insert ──────────────────
    const newLesson = await db.transaction(async (tx) => {
      await lockHomePoolsForBooking(tx, householdId);
      // Serialize concurrent bookings on the same calendar day (LA time).
      // pg_advisory_xact_lock takes a bigint; we hash the day string.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${"lesson-day:" + laDateStr}))`,
      );
      // Per-household balance lock, acquired strictly after the day lock to
      // match the global ordering (ADR 036 §1). Concurrent bookings on the
      // same household serialize; concurrent bookings on different
      // households do not.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${"household-balance:" + householdId}))`,
      );

      if (!(await arePoolsStillBookable(tx, [body.locationId], householdId))) {
        return { kind: "pool_unavailable" as const };
      }
      if (!(await areSwimmersStillActive(tx, body.swimmerIds, householdId))) {
        return { kind: "swimmer_removed" as const };
      }

      // Household billing flags (ADR 043). Loaded under the balance lock
      // so a concurrent coach toggle can't race the price we compute
      // below. Null column → derive from active-swimmer count; alwaysChargeOneKidRate
      // collapses pricing to 1. allowFourKidLessons gates a 4-kid parent
      // booking (the handler enforces; the lesson_swimmers insert would
      // otherwise go through at the 4-kid rate).
      const householdRows = await tx
        .select({
          allowFourKidLessons: households.allowFourKidLessons,
          alwaysChargeOneKidRate: households.alwaysChargeOneKidRate,
        })
        .from(households)
        .where(eq(households.id, householdId))
        .limit(1);
      const householdRow = householdRows[0];
      if (!householdRow) {
        return { kind: "household_missing" as const };
      }
      if (swimmerCount === 4 && !householdRow.allowFourKidLessons) {
        return { kind: "four_kid_not_allowed" as const };
      }
      const effectiveCount: SwimmerCount = householdRow.alwaysChargeOneKidRate
        ? 1
        : swimmerCount;
      const priceCents = priceForLesson(durationMinutes, effectiveCount);

      // Fetch fresh state inside the lock.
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

      const slotParams = {
        date: laDateStr,
        durationMinutes: body.durationMinutes,
        locationId: body.locationId,
        existingLessons: existingLessonRows.map((row) => ({
          startsAt: row.startsAt,
          durationMinutes: row.durationMinutes,
          locationId: row.locationId,
        })),
        blockedTimes: blockedRows.map((row) => ({ startsAt: row.startsAt, endsAt: row.endsAt, locationId: row.locationId })),
        poolClosures: selectClosuresForLocation(closureRows, body.locationId),
        yearlyClosures: selectYearlyClosuresForLocation(yearlyClosureRows, body.locationId),
        driveTimes: bufferRows.map((row) => ({
          fromLocationId: row.fromLocationId,
          toLocationId: row.toLocationId,
          minutes: row.minutes,
          source: row.source,
        })),
        config: mapConfigRow(config),
        seasons,
        overrides,
        gcalBusyTimes: [],
        nowUtc,
      };
      const availableSlots = computeAvailableSlots(slotParams);

      const slotAvailable = availableSlots.some(
        (slot) => slot.startsAt.getTime() === startsAt.getTime(),
      );

      if (!slotAvailable) {
        const reason = diagnoseSlotRejection(slotParams, startsAt.getTime());
        return { kind: "rejected" as const, reason };
      }

      // Balance gate (ADR 036 §4). Read inside the household lock so a
      // concurrent charge/refund can't flip the number between the read
      // and the ledger insert below. The 422 response carries the
      // shortfall so the UI can show the exact "add $X" CTA.
      const balanceCents = await getHouseholdBalance(householdId, tx);
      if (balanceCents < priceCents) {
        return {
          kind: "insufficient_balance" as const,
          balanceCents,
          priceCents,
        };
      }

      const approval = await needsApproval(householdId, body.locationId, tx);
      const type = body.swimmerIds.length === 1 ? "private" : "family";
      const now = new Date();

      const insertedRows = await tx
        .insert(lessons)
        .values({
          householdId,
          locationId: body.locationId,
          startsAt,
          durationMinutes: body.durationMinutes,
          type,
          status: approval ? "pending" : "approved",
          requestedBy: profileId,
          ...(approval
            ? { expiresAt: new Date(startsAt.getTime() - config.bookingMinAdvanceHours * 60 * 60 * 1000) }
            : { approvedAt: now, approvedBy: null }),
        })
        .returning();

      // ADR 034: INSERT of a live lesson; narrow identity columns.
      const inserted = requireLiveLessonFields(insertedRows[0]!);

      await tx.insert(lessonSwimmers).values(
        body.swimmerIds.map((swimmerId) => ({ lessonId: inserted.id, swimmerId })),
      );

      // Charge the balance for this lesson. applyLedgerEntry writes the
      // matching household_audit_log row in the same tx, so a rollback
      // unwinds the lesson insert, the swimmer links, and the charge
      // together.
      await applyLedgerEntry(tx, {
        entryType: "lesson_charge",
        householdId,
        actorId: profileId,
        lessonId: inserted.id,
        amountCents: -priceCents,
      });

      // Parent booking email outbox (ADR 028). Auto-approved bookings get
      // the confirmed email directly; never a request-received email on top.
      const outboxId = await enqueueLessonEmail(tx, {
        lessonId: inserted.id,
        event: inserted.status === "approved" ? "lesson_confirmed" : "booking_requested",
        actorRole: "parent",
        // initiatedBy is only read by LessonConfirmed; passing it on both
        // branches is harmless and keeps the semantic ("parent made this
        // booking") true for both the auto-approved and future-approved
        // audit trail.
        initiatedBy: "parent",
      });

      // Coach alert row (ADR 031). Written inside the same tx as the lesson
      // insert so a rollback also rolls back the notification. The send
      // itself fires in a post-commit microtask below.
      const coachNotificationId = await notifyBookingCreated(
        tx,
        inserted.id,
        inserted.status === "approved",
      );

      return {
        kind: "ok" as const,
        lesson: inserted,
        outboxId,
        coachNotificationId,
      };
    });

    if (newLesson.kind === "rejected") {
      req.log.warn(
        {
          event: "slot_unavailable",
          route: "POST /lessons",
          reason: newLesson.reason,
          startsAt: startsAt.toISOString(),
          durationMinutes: body.durationMinutes,
          locationId: body.locationId,
        },
        "slot rejected on booking recheck",
      );
      // Pool closures get a dedicated code so the client can show "Pool
      // closed" instead of the generic "slot no longer available" copy.
      const code = newLesson.reason === "pool_closed" ? "pool_closed" : "slot_unavailable";
      res.status(422).json({ error: code });
      return;
    }
    if (newLesson.kind === "insufficient_balance") {
      res.status(422).json({
        error: "insufficient_balance",
        balanceCents: newLesson.balanceCents,
        priceCents: newLesson.priceCents,
        shortfallCents: newLesson.priceCents - newLesson.balanceCents,
      });
      return;
    }
    if (newLesson.kind === "four_kid_not_allowed") {
      // ADR 043 parent gate — the household has not opted in to 4-swimmer
      // bookings. Coach can still book 4; parents need an OK.
      res.status(422).json({ error: "four_kid_lessons_not_allowed" });
      return;
    }
    if (newLesson.kind === "pool_unavailable") {
      res.status(422).json({ error: "pool_unavailable" });
      return;
    }
    if (newLesson.kind === "swimmer_removed") {
      res.status(422).json({ error: "swimmer_removed" });
      return;
    }
    if (newLesson.kind === "household_missing") {
      // Shouldn't reach here under requireHouseholdMember; defensive.
      res.status(404).json({ error: "household_not_found" });
      return;
    }
    const {
      lesson: committedLesson,
      outboxId: committedOutboxId,
      coachNotificationId,
    } = newLesson;

    queueCoachNotificationSend(coachNotificationId);

    // Fetch swimmers for response.
    const swimmerResponseRows = await db
      .select({ swimmerId: lessonSwimmers.swimmerId, firstName: swimmers.firstName, lastName: swimmers.lastName })
      .from(lessonSwimmers)
      .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
      .where(eq(lessonSwimmers.lessonId, committedLesson.id));

    const lessonSwimmerList: LessonSwimmer[] = swimmerResponseRows.map((row) => ({
      swimmerId: row.swimmerId,
      firstName: row.firstName,
      lastName: row.lastName,
    }));

    const responseBody: LessonResponse = {
      id: committedLesson.id,
      householdId: committedLesson.householdId,
      locationId: committedLesson.locationId,
      startsAt: committedLesson.startsAt.toISOString(),
      durationMinutes: committedLesson.durationMinutes as 30 | 45 | 60,
      type: committedLesson.type,
      status: committedLesson.status,
      swimmers: lessonSwimmerList,
      expiresAt: committedLesson.expiresAt?.toISOString() ?? null,
      approvedAt: committedLesson.approvedAt?.toISOString() ?? null,
      declinedAt: null,
      declineReason: null,
      movedAt: null,
      previousStartsAt: null,
      createdAt: committedLesson.createdAt.toISOString(),
    };

    res.status(201).json(responseBody);
    // A new booking can be created directly in status='approved' when the
    // household's auto-approval rule fires (ADR 021). The reconcile is a
    // no-op for pending bookings but required for auto-approved ones, so
    // fire the microtask unconditionally — mirrors the other lesson routes.
    queueMicrotask(() => { void syncLessonToGoogle(committedLesson.id); });
    // Parent booking email — post-commit sender. The sender's claim lease
    // + Resend Idempotency-Key keep this safe against the cron drain
    // racing on the same row.
    queueMicrotask(() => { void sendLessonEmailOutboxRow(committedOutboxId); });
  }),
);

// ── POST /lessons/batch/preview ───────────────────────────────────────────────

// Batch preview and submit live in apps/api/src/lib/batchBooking.ts so the
// coach batch routes can plug the same pipeline. Everything below is a thin
// route-layer wrapper: parent-only auth guards, body/household guard, then
// previewBatch / submitBatch, HTTP status mapping and post-commit queues.

interface RecurringWeeksLimits {
  minWeeks: number;
  maxWeeks: number;
}

// The allowed range when a parent's weekly booking is too short, or runs past
// the booking window. Null when the length is fine.
async function findRecurringWeeksViolation(
  body: BatchPreviewBody | BatchSubmitBody,
  nowUtc: Date,
): Promise<RecurringWeeksLimits | null> {
  if (body.mode !== "weekly") return null;
  const configRows = await db
    .select({ bookingMaxAdvanceWeeks: availabilityConfig.bookingMaxAdvanceWeeks })
    .from(availabilityConfig)
    .limit(1);
  const config = configRows[0];
  // previewBatch and submitBatch answer 503 when there is no config.
  if (config === undefined) return null;
  const maxWeeks = maxRecurringWeeksInWindow({
    weekdays: body.pattern.map((pair) => pair.weekday),
    startDate: body.startDate,
    windowEndDate: bookingWindowEnd(nowUtc, config.bookingMaxAdvanceWeeks),
    maxLessons: BATCH_LESSON_MAX,
  });
  if (body.weeks >= MIN_RECURRING_WEEKS && body.weeks <= maxWeeks) return null;
  return { minWeeks: MIN_RECURRING_WEEKS, maxWeeks };
}

async function parentBatchGuard(
  body: BatchPreviewBody | BatchSubmitBody,
  callerHouseholdId: string,
): Promise<
  { ok: true } | { ok: false; status: number; error: string; limits?: RecurringWeeksLimits }
> {
  if (body.householdId !== callerHouseholdId) {
    return { ok: false, status: 403, error: "Forbidden" };
  }
  const guard = await assertBatchHouseholdAndSwimmers(body, callerHouseholdId);
  if (!guard.ok) return guard;
  const limits = await findRecurringWeeksViolation(body, getNowUtc());
  if (limits !== null) {
    return { ok: false, status: 422, error: "recurring_weeks_out_of_range", limits };
  }
  const violation = await findParentLessonRuleViolation(
    resolveFinalCandidates(body),
    guard.birthDateById,
    callerHouseholdId,
  );
  if (violation !== null) return { ok: false, status: 422, error: violation };
  return { ok: true };
}

lessonsRouter.post(
  "/batch/preview",
  requireParent,
  requireHouseholdMember,
  requireHouseholdRole("manager"),
  previewLimiter,
  validate({ body: BatchPreviewBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as BatchPreviewBody;
    const { householdId } = req;

    const guard = await parentBatchGuard(body, householdId);
    if (!guard.ok) {
      res.status(guard.status).json({ error: guard.error, ...guard.limits });
      return;
    }

    const result = await previewBatch({
      body,
      householdId,
      nowUtc: getNowUtc(),
    });
    if (result.kind === "no_config") {
      res.status(503).json({ error: "Availability config not found" });
      return;
    }
    const response: BatchPreviewResponse = {
      needsApproval: result.needsApproval,
      picks: result.picks,
    };
    res.json(response);
  }),
);

// ── POST /lessons/batch ───────────────────────────────────────────────────────

lessonsRouter.post(
  "/batch",
  requireParent,
  requireHouseholdMember,
  requireHouseholdRole("manager"),
  // ADR 036 Phase 8 Part B Stop 3 piece 3: same acceptance gate as
  // single booking. Multiple + recurring batches both land here.
  requireCurrentPolicyAcceptance,
  bookingLimiter,
  validate({ body: BatchSubmitBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as BatchSubmitBody;
    const { householdId } = req;
    const profileId = req.profile.id;

    const guard = await parentBatchGuard(body, householdId);
    if (!guard.ok) {
      res.status(guard.status).json({ error: guard.error, ...guard.limits });
      return;
    }

    const result = await submitBatch({
      body,
      householdId,
      profileId,
      nowUtc: getNowUtc(),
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
      res.status(422).json({ error: "swimmer_removed" });
      return;
    }
    if (result.kind === "picks_conflict") {
      // Log aggregated metadata only: a count and the enum reason codes.
      // The per-pick startsAt is a specific datetime tied to a kid's
      // lesson request and should not sit in server logs (accounts.md).
      // The full conflicts array still goes back in the 422 response.
      req.log.warn(
        {
          event: "picks_conflict",
          route: "POST /lessons/batch",
          conflictCount: result.conflicts.length,
          reasons: result.conflicts.map((conflict) => conflict.reason ?? conflict.state),
        },
        "batch rejected on recheck",
      );
      res.status(422).json({ error: "picks_conflict", conflicts: result.conflicts });
      return;
    }
    if (result.kind === "insufficient_balance") {
      req.log.warn(
        {
          event: "insufficient_balance",
          route: "POST /lessons/batch",
          balanceCents: result.balanceCents,
          totalPriceCents: result.totalPriceCents,
        },
        "batch rejected on balance check",
      );
      res.status(422).json({
        error: "insufficient_balance",
        balanceCents: result.balanceCents,
        priceCents: result.totalPriceCents,
        shortfallCents: result.totalPriceCents - result.balanceCents,
      });
      return;
    }

    for (const lesson of result.lessons) {
      if (lesson.status === "approved") {
        queueMicrotask(() => {
          void syncLessonToGoogle(lesson.id);
        });
      }
    }
    queueMicrotask(() => {
      void sendLessonEmailOutboxRow(result.outboxId);
    });

    const confirmedLessons = result.lessons.filter((lesson) => lesson.status === "approved");
    const confirmedCount = confirmedLessons.length;
    const pendingCount = result.lessons.filter((lesson) => lesson.status === "pending").length;

    // Coach notification fires once with a batch summary. The inbox-count
    // argument that justified a single parent email for the batch applies
    // to the coach's channel too — notifyBookingCreated's per-lesson stub
    // would otherwise fire N times per submission. The row itself was
    // written inside the batch tx; this just queues the send.
    queueCoachNotificationSend(result.coachNotificationId);

    // Signed token for the "Add all to calendar" button on the success
    // screen (scoped to the confirmed lessons, expires 24h after the last
    // start). Null when nothing is confirmed yet. See lib/calendarToken.ts.
    const calendarToken = buildCalendarTokenForLessons(
      confirmedLessons.map((lesson) => ({ id: lesson.id, startsAt: lesson.startsAt })),
    );

    const response: BatchSubmitSuccessResponse = {
      batchId: result.batch.id,
      mode: body.mode,
      lessonIds: result.lessons.map((lesson) => lesson.id),
      confirmedCount,
      pendingCount,
      calendarToken,
    };
    res.status(201).json(response);
  }),
);

const BatchIdParamsSchema = z.object({ batchId: z.string().uuid() });

// ── GET /lessons/batch/:batchId ─────────────────────────────────────────────
// Returns exactly the set of lessons that DELETE
// /lessons/batch/:batchId/remaining would cancel: same batch, same household,
// pending or approved, strictly future-dated. The parent cancel-remaining
// confirm dialog reads this so its listed lessons match the API's canceled
// set 1:1 instead of filtering the household's upcoming list heuristically.

lessonsRouter.get(
  "/batch/:batchId",
  requireParent,
  requireHouseholdMember,
  validate({ params: BatchIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const batchId = req.params.batchId as string;
    const { householdId } = req;
    const nowUtc = getNowUtc();

    const batchRows = await db
      .select({ id: bookingBatches.id, mode: bookingBatches.mode })
      .from(bookingBatches)
      .where(and(eq(bookingBatches.id, batchId), eq(bookingBatches.householdId, householdId)))
      .limit(1);
    const batch = batchRows[0];
    if (!batch) {
      res.status(404).json({ error: "Batch not found" });
      return;
    }

    const lessonRows = (await db
      .select({
        id: lessons.id,
        locationId: lessons.locationId,
        locationName: lessonLocations.name,
        startsAt: lessons.startsAt,
        durationMinutes: lessons.durationMinutes,
        type: lessons.type,
        status: lessons.status,
        expiresAt: lessons.expiresAt,
        approvedAt: lessons.approvedAt,
        declinedAt: lessons.declinedAt,
        declineReason: lessons.declineReason,
        movedAt: lessons.movedAt,
        previousStartsAt: lessons.previousStartsAt,
        createdAt: lessons.createdAt,
        batchId: lessons.batchId,
      })
      .from(lessons)
      .innerJoin(lessonLocations, eq(lessons.locationId, lessonLocations.id))
      .where(
        and(
          eq(lessons.batchId, batchId),
          eq(lessons.householdId, householdId),
          inArray(lessons.status, ["pending", "approved"]),
          gt(lessons.startsAt, nowUtc),
        ),
      )
      .orderBy(asc(lessons.startsAt)))
      // INNER JOIN on lessonLocations + status IN ('pending','approved')
      // guarantees locationId non-null; narrow per ADR 034.
      .map(requireLiveLocationId);

    const lessonIds = lessonRows.map((row) => row.id);
    const [swimmerRows, chargeByLessonId] = await Promise.all([
      lessonIds.length > 0
        ? db
            .select({
              lessonId: lessonSwimmers.lessonId,
              swimmerId: lessonSwimmers.swimmerId,
              firstName: swimmers.firstName,
              lastName: swimmers.lastName,
            })
            .from(lessonSwimmers)
            .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
            .where(inArray(lessonSwimmers.lessonId, lessonIds))
        : Promise.resolve([] as Array<{
            lessonId: string;
            swimmerId: string;
            firstName: string;
            lastName: string;
          }>),
      // Per-lesson outstanding charge so the cancel-remaining confirm
      // dialog can sum authoritative amounts instead of pricing from
      // the browser. Free-lesson rows get null (no refund line). Scoped
      // to the requesting household so a mistargeted call can't surface
      // a charge from another household's lesson.
      loadOutstandingChargesByLessonId(lessonIds, householdId),
    ]);
    const swimmersByLesson = new Map<string, LessonSwimmer[]>();
    for (const row of swimmerRows) {
      const list = swimmersByLesson.get(row.lessonId) ?? [];
      list.push({ swimmerId: row.swimmerId, firstName: row.firstName, lastName: row.lastName });
      swimmersByLesson.set(row.lessonId, list);
    }

    const body: UpcomingLesson[] = lessonRows.map((row) => ({
      id: row.id,
      locationId: row.locationId,
      locationName: row.locationName,
      startsAt: row.startsAt.toISOString(),
      durationMinutes: row.durationMinutes as 30 | 45 | 60,
      type: row.type,
      status: row.status,
      swimmers: swimmersByLesson.get(row.id) ?? [],
      expiresAt: row.expiresAt?.toISOString() ?? null,
      approvedAt: row.approvedAt?.toISOString() ?? null,
      declinedAt: row.declinedAt?.toISOString() ?? null,
      declineReason: row.declineReason ?? null,
      movedAt: row.movedAt?.toISOString() ?? null,
      previousStartsAt: row.previousStartsAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      batchId: row.batchId,
      batchMode: batch.mode === "manual" || batch.mode === "weekly" ? batch.mode : null,
      chargeAmountCents: chargeByLessonId.get(row.id) ?? null,
    }));

    res.json(body);
  }),
);

// Per-sibling outstanding charge. Batches are capped at 20 lessons (ADR
// 030), so a per-lesson call to the existing ledger reader beats building
// a batched join for one extra query. Returns a map keyed by lesson id;
// absent entries are "no outstanding charge" (free lesson or pre-Phase-4
// row) and the client renders no refund line for them.
async function loadOutstandingChargesByLessonId(
  lessonIds: string[],
  householdId: string,
): Promise<Map<string, number>> {
  if (lessonIds.length === 0) return new Map();
  const entries = await Promise.all(
    lessonIds.map(async (id) =>
      [id, await getLessonOutstandingChargeCents(id, householdId)] as const,
    ),
  );
  const map = new Map<string, number>();
  for (const [id, amount] of entries) {
    if (amount !== null) map.set(id, amount);
  }
  return map;
}

// ── DELETE /lessons/batch/:batchId/remaining ─────────────────────────────────
// Owners / managers cancel every future-dated pending + approved lesson in the
// batch under the same rules as single-lesson cancel. One transaction, one
// audit row, one batch_canceled outbox row (CANCEL VEVENTs only for lessons
// that had invites; pending ones listed in the text). See ADR 030.

lessonsRouter.delete(
  "/batch/:batchId/remaining",
  requireParent,
  requireHouseholdMember,
  requireHouseholdRole("manager"),
  validate({ params: BatchIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const batchId = req.params.batchId as string;
    const { householdId } = req;
    const profileId = req.profile.id;

    const batchRows = await db
      .select()
      .from(bookingBatches)
      .where(and(eq(bookingBatches.id, batchId), eq(bookingBatches.householdId, householdId)))
      .limit(1);
    const batch = batchRows[0];
    if (!batch) {
      res.status(404).json({ error: "Batch not found" });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const now = new Date();

      // Lock + load every future-dated pending/approved lesson in the batch.
      // Past lessons are left alone. Match single-lesson cancel's "lesson_in_past"
      // rule by filtering on starts_at > now.
      const toCancel = (
        await lockLessons(
          tx,
          and(
            eq(lessons.batchId, batchId),
            inArray(lessons.status, ["pending", "approved"]),
            gt(lessons.startsAt, now),
          ),
        )
      )
        // Live pending/approved lessons: narrow per ADR 034.
        .map(requireLiveLessonFields)
        .sort((first, second) => first.startsAt.getTime() - second.startsAt.getTime());

      if (toCancel.length === 0) return { kind: "none" as const };

      // Snapshot pre-bump calendar_sequence per lesson; only lessons that had
      // a prior invite get CANCEL rows. Pending-only lessons appear in the
      // email body text but not in the .ics (matches single-lesson rules).
      const sequenceByLesson = new Map<string, number>();
      for (const lesson of toCancel) {
        sequenceByLesson.set(lesson.id, lesson.calendarSequence);
      }

      const invitedIdSet = new Set(
        toCancel.filter((lesson) => lesson.calendarInviteSentAt !== null).map((lesson) => lesson.id),
      );
      const allIds = toCancel.map((lesson) => lesson.id);

      // Bump calendar_sequence on every canceled lesson so the sender's
      // send-time filter sees snapshot+1 for ALL of them (invited and
      // pending alike). Only invited lessons produce a CANCEL VEVENT; the
      // ics builder consults `wasInvited` on each payload lesson to decide.
      await tx
        .update(lessons)
        .set({
          status: "canceled",
          canceledAt: now,
          canceledBy: profileId,
          calendarSequence: sql`${lessons.calendarSequence} + 1` as unknown as number,
        })
        .where(inArray(lessons.id, allIds));

      // ADR 036 §4: batch cancel-remaining refunds each charged lesson's
      // lesson_charge in the same transaction as the status flip. The
      // shared helper takes the household's balance lock and loops
      // refundLessonCharge — free-lesson and pre-Phase-4 rows refund $0
      // and are absent from the returned map. Every lesson in the batch
      // belongs to the same household (filter above), so one lock is
      // acquired.
      const refundByLessonId = await refundLessonsForStatusChange(tx, {
        lessons: toCancel.map((lesson) => ({
          lessonId: lesson.id,
          householdId,
        })),
        actorId: profileId,
      });
      // Helper returns refund amounts already in the positive-cents
      // direction (sign flipped from the stored charge), so a straight
      // sum is the dollar total that lands back on the household. A
      // fully-free batch has no entries and sums to 0.
      let totalRefundAmountCents = 0;
      for (const amount of refundByLessonId.values()) {
        totalRefundAmountCents += amount;
      }
      const newBalanceCents = await getHouseholdBalance(householdId, tx);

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

      // Per-lesson swimmer first names so the batch email can render each
      // row's kids. The batch-wide `swimmerFirstNames` field below is the
      // sorted union across all canceled lessons for the email intro.
      const perLessonSwimmerRows = await tx
        .select({
          lessonId: lessonSwimmers.lessonId,
          firstName: swimmers.firstName,
        })
        .from(lessonSwimmers)
        .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
        .where(inArray(lessonSwimmers.lessonId, allIds))
        .orderBy(swimmers.firstName);
      const firstNamesByLessonId = new Map<string, string[]>();
      for (const row of perLessonSwimmerRows) {
        const list = firstNamesByLessonId.get(row.lessonId) ?? [];
        list.push(row.firstName);
        firstNamesByLessonId.set(row.lessonId, list);
      }
      const swimmerFirstNames = Array.from(
        new Set(perLessonSwimmerRows.map((row) => row.firstName)),
      ).sort((a, b) => a.localeCompare(b));

      const locationOf = await loadEmailLocations(
        tx,
        toCancel.map((lesson) => lesson.locationId),
      );

      const payloadLessons: BatchEmailLesson[] = toCancel.map((lesson) => ({
        lessonId: lesson.id,
        startsAtUtc: lesson.startsAt.toISOString(),
        durationMinutes: lesson.durationMinutes as 30 | 45 | 60,
        status: "canceled" as const,
        location: locationOf(lesson.locationId),
        swimmerFirstNames: firstNamesByLessonId.get(lesson.id) ?? [],
        // Pre-bump value. Every canceled lesson was bumped by one above, so
        // the sender's filter check (live === stored + 1) passes for both
        // invited and pending-only rows. wasInvited distinguishes the two:
        // invited rows produce a CANCEL VEVENT, pending-only rows don't.
        calendarSequence: sequenceByLesson.get(lesson.id)!,
        wasInvited: invitedIdSet.has(lesson.id),
      }));

      const payload: BatchEmailPayload = {
        batchId,
        mode: batch.mode as "manual" | "weekly",
        ...(batch.mode === "weekly" && batch.weeklyPattern && batch.weeklyStartDate && batch.weeklyWeeks !== null
          ? {
              weekly: {
                pattern: batch.weeklyPattern,
                startDate: batch.weeklyStartDate,
                weeks: batch.weeklyWeeks,
              },
            }
          : {}),
        location: locationOf(toCancel[0]!.locationId),
        swimmerFirstNames,
        lessons: payloadLessons,
      };

      // Next (batch_id, event='batch_canceled') sequence. Starts at 0.
      const seqRows = await tx
        .select({ max: max(lessonEmailOutbox.sequence) })
        .from(lessonEmailOutbox)
        .where(
          and(
            eq(lessonEmailOutbox.batchId, batchId),
            eq(lessonEmailOutbox.event, "batch_canceled"),
          ),
        );
      const nextSeq = (seqRows[0]?.max ?? -1) + 1;

      const outboxInsert = await tx
        .insert(lessonEmailOutbox)
        .values({
          batchId,
          lessonId: null,
          event: "batch_canceled",
          sequence: nextSeq,
          recipientProfileIds,
          icsMethod: null,
          icsSequence: null,
          payload,
        })
        .returning({ id: lessonEmailOutbox.id });
      const outboxId = outboxInsert[0]!.id;

      await tx.insert(householdAuditLog).values({
        householdId,
        actorId: profileId,
        action: "lesson_batch_canceled_remaining",
        payload: {
          batchId,
          canceledLessonIds: allIds,
          invitedLessonIds: Array.from(invitedIdSet),
        },
      });

      // Coach alert row (ADR 031). Inside the same tx so a rollback also
      // rolls back the notification. The send fires in a post-commit
      // microtask below.
      const coachNotificationId = await notifyCoachOfBatchChange(
        tx,
        batchId,
        "canceled_remaining",
        { lessonCount: allIds.length },
      );

      return {
        kind: "canceled" as const,
        canceledIds: allIds,
        outboxId,
        coachNotificationId,
        totalRefundAmountCents,
        newBalanceCents,
      };
    });

    if (result.kind === "none") {
      res.status(409).json({ error: "no_remaining_lessons" });
      return;
    }

    for (const lessonId of result.canceledIds) {
      queueMicrotask(() => { void syncLessonToGoogle(lessonId); });
    }
    queueMicrotask(() => { void sendLessonEmailOutboxRow(result.outboxId); });

    // One coach notification per batch cancel, not per lesson — mirrors
    // the single-lesson notifyCoachOfChange hook but at the batch grain so
    // the coach's channel sees a summary. Row was written in the tx above;
    // this just queues the send.
    queueCoachNotificationSend(result.coachNotificationId);

    const body: BatchCancelRemainingResponse = {
      batchId,
      totalRefundAmountCents: result.totalRefundAmountCents,
      newBalanceCents: result.newBalanceCents,
      canceledLessonIds: result.canceledIds,
      canceledCount: result.canceledIds.length,
    };
    res.json(body);
  }),
);

// ── GET /lessons/:id/calendar.ics ─────────────────────────────────────────────
//
// Parent-facing download used by the "Add to calendar" button on the booking
// confirmation dialog and the lesson detail page. Reuses buildIcs with
// METHOD:PUBLISH so Apple Calendar and Outlook add the event directly
// instead of treating it as an invitation that still needs a reply. UID is
// the same as the email .ics and SEQUENCE reads from
// lesson.calendar_sequence, so any reschedule-driven REQUEST or CANCEL
// email that lands later merges with (or supersedes) this event.

lessonsRouter.get(
  "/:id/calendar.ics",
  requireParent,
  requireHouseholdMember,
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const id = req.params.id as string;

    const lessonRows = await db
      .select({
        id: lessons.id,
        status: lessons.status,
        startsAt: lessons.startsAt,
        durationMinutes: lessons.durationMinutes,
        calendarSequence: lessons.calendarSequence,
        locationName: lessonLocations.name,
        locationAddress: lessonLocations.address,
        locationCity: lessonLocations.city,
        locationState: lessonLocations.state,
        locationZip: lessonLocations.zip,
      })
      .from(lessons)
      .innerJoin(lessonLocations, eq(lessons.locationId, lessonLocations.id))
      .where(and(eq(lessons.id, id), eq(lessons.householdId, req.householdId)))
      .limit(1);

    const lessonRow = lessonRows[0];
    if (!lessonRow) {
      res.status(404).json({ error: "Lesson not found" });
      return;
    }
    // The file says CONFIRMED, so only a confirmed lesson gets one.
    if (lessonRow.status !== "approved" && lessonRow.status !== "completed") {
      res.status(409).json({ error: "lesson_not_confirmed" });
      return;
    }

    const swimmerRows = await db
      .select({ firstName: swimmers.firstName })
      .from(lessonSwimmers)
      .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
      .where(eq(lessonSwimmers.lessonId, id));

    const startsAt = lessonRow.startsAt;
    const endsAt = new Date(startsAt.getTime() + lessonRow.durationMinutes * 60_000);
    const siteUrl = getEnv().siteUrl;

    const { body } = buildIcs({
      method: "PUBLISH",
      sequence: lessonRow.calendarSequence,
      payload: {
        lessonId: lessonRow.id,
        startsAtUtc: startsAt.toISOString(),
        endsAtUtc: endsAt.toISOString(),
        swimmerFirstNames: swimmerRows.map((row) => row.firstName),
        location: {
          id: "",
          name: lessonRow.locationName,
          address: lessonRow.locationAddress,
          city: lessonRow.locationCity,
          state: lessonRow.locationState,
          zip: lessonRow.locationZip,
          isHomePool: false,
        },
        deepLink: buildDeepLink(siteUrl, lessonRow.id),
      },
    });

    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    // `inline` (not `attachment`) so iPhone Safari pops the native "Add
    // All" sheet instead of a download prompt. Matches the public
    // signed-token route for consistency across the two surfaces.
    res.setHeader("Content-Disposition", `inline; filename="lessons.ics"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.send(body);
  }),
);

// ── GET /lessons/:id ──────────────────────────────────────────────────────────

lessonsRouter.get(
  "/:id",
  requireParent,
  requireHouseholdMember,
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const id = req.params.id as string;

    const lessonRows = await db
      .select({
        id: lessons.id,
        locationId: lessons.locationId,
        locationName: lessonLocations.name,
        startsAt: lessons.startsAt,
        durationMinutes: lessons.durationMinutes,
        type: lessons.type,
        status: lessons.status,
        expiresAt: lessons.expiresAt,
        approvedAt: lessons.approvedAt,
        declinedAt: lessons.declinedAt,
        declineReason: lessons.declineReason,
        movedAt: lessons.movedAt,
        previousStartsAt: lessons.previousStartsAt,
        createdAt: lessons.createdAt,
        batchId: lessons.batchId,
        batchMode: bookingBatches.mode,
      })
      .from(lessons)
      .innerJoin(lessonLocations, eq(lessons.locationId, lessonLocations.id))
      .leftJoin(bookingBatches, eq(lessons.batchId, bookingBatches.id))
      .where(and(eq(lessons.id, id), eq(lessons.householdId, req.householdId)))
      .limit(1);

    const rawLessonRow = lessonRows[0];
    if (!rawLessonRow) {
      res.status(404).json({ error: "Lesson not found" });
      return;
    }
    // ADR 034: parent lesson detail never renders anonymized rows; narrow.
    const lessonRow = requireLiveLocationId(rawLessonRow);

    const [swimmerRows, chargeAmountCents] = await Promise.all([
      db
        .select({ swimmerId: lessonSwimmers.swimmerId, firstName: swimmers.firstName, lastName: swimmers.lastName })
        .from(lessonSwimmers)
        .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
        .where(eq(lessonSwimmers.lessonId, id)),
      // ADR 036 Phase 8 Part B: lesson detail carries the current
      // outstanding charge so the parent cancel-confirmation can show
      // "You'll get $X back". Scoped to the requesting household;
      // the lesson row above is already household-scoped via
      // requireHouseholdMember + the SELECT WHERE. null = free lesson
      // or already-refunded.
      getLessonOutstandingChargeCents(id, req.householdId),
    ]);

    const body: UpcomingLesson = {
      id: lessonRow.id,
      locationId: lessonRow.locationId,
      locationName: lessonRow.locationName,
      startsAt: lessonRow.startsAt.toISOString(),
      durationMinutes: lessonRow.durationMinutes as 30 | 45 | 60,
      type: lessonRow.type,
      status: lessonRow.status,
      swimmers: swimmerRows.map((row) => ({
        swimmerId: row.swimmerId,
        firstName: row.firstName,
        lastName: row.lastName,
      })),
      expiresAt: lessonRow.expiresAt?.toISOString() ?? null,
      approvedAt: lessonRow.approvedAt?.toISOString() ?? null,
      declinedAt: lessonRow.declinedAt?.toISOString() ?? null,
      declineReason: lessonRow.declineReason ?? null,
      movedAt: lessonRow.movedAt?.toISOString() ?? null,
      previousStartsAt: lessonRow.previousStartsAt?.toISOString() ?? null,
      createdAt: lessonRow.createdAt.toISOString(),
      batchId: lessonRow.batchId,
      batchMode:
        lessonRow.batchMode === "manual" || lessonRow.batchMode === "weekly"
          ? lessonRow.batchMode
          : null,
      chargeAmountCents,
    };

    res.json(body);
  }),
);

// ── DELETE /lessons/:id ───────────────────────────────────────────────────────

lessonsRouter.delete(
  "/:id",
  requireParentOrCoach,
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const id = req.params.id as string;
    const profileId = req.profile.id;
    const isCoach = req.profile.role === "coach";

    let lessonToCancel: typeof lessons.$inferSelect | undefined;

    if (isCoach) {
      const rows = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
      lessonToCancel = rows[0];
      if (!lessonToCancel) { res.status(404).json({ error: "Lesson not found" }); return; }
    } else {
      const memberRows = await db
        .select({ householdId: householdMembers.householdId, role: householdMembers.role })
        .from(householdMembers)
        .where(eq(householdMembers.profileId, profileId))
        .limit(1);
      const member = memberRows[0];
      if (!member || HOUSEHOLD_ROLE_RANK[member.role as HouseholdRole] < HOUSEHOLD_ROLE_RANK["manager"]) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
      const rows = await db
        .select()
        .from(lessons)
        .where(and(eq(lessons.id, id), eq(lessons.householdId, member.householdId)))
        .limit(1);
      lessonToCancel = rows[0];
      if (!lessonToCancel) { res.status(404).json({ error: "Lesson not found" }); return; }
    }

    if (lessonToCancel.anonymizedAt != null) {
      res.status(409).json({ error: "lesson_anonymized" });
      return;
    }

    if (!["pending", "approved"].includes(lessonToCancel.status)) {
      res.status(422).json({ error: "lesson_not_active" });
      return;
    }

    if (!isCoach && lessonToCancel.startsAt <= new Date()) {
      res.status(422).json({ error: "lesson_in_past" });
      return;
    }

    const cancelResult = await db.transaction(async (tx) => {
      if (!(await lockUnchangedLesson(tx, lessonToCancel))) return null;

      // ADR 036 §4: cancel refunds to the balance in the same tx as the
      // status change. Per-household balance lock keeps a concurrent
      // charge or refund from racing us. Free-lesson rows have no
      // matching lesson_charge, so refundLessonCharge no-ops; pre-Phase-4
      // historical lessons similarly refund $0.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${"household-balance:" + lessonToCancel.householdId}))`,
      );

      await tx
        .update(lessons)
        .set({ status: "canceled", canceledAt: new Date(), canceledBy: profileId })
        .where(eq(lessons.id, id));

      const refund = await refundLessonCharge(tx, {
        householdId: lessonToCancel.householdId!,
        lessonId: id,
        actorId: profileId,
      });
      // Phase 7: when the refund actually landed, snapshot the amount +
      // post-refund balance into the email payload. `refunded: false`
      // (free lesson or already-refunded) leaves both null, and the
      // template suppresses the refund line.
      const newBalanceCents = refund.refunded
        ? await getHouseholdBalance(lessonToCancel.householdId!, tx)
        : null;

      // Parent booking email outbox (ADR 028). Writes CANCEL .ics iff a
      // prior invite was issued; sends a plain-content email otherwise.
      const cancelOutboxId = await enqueueLessonEmail(tx, {
        lessonId: id,
        event: "lesson_canceled",
        actorRole: isCoach ? "coach" : "parent",
        refundAmountCents: refund.refunded ? refund.amountCents : null,
        newBalanceCents,
      });

      await tx.insert(householdAuditLog).values({
        householdId: lessonToCancel.householdId!,
        actorId: profileId,
        action: "lesson_canceled",
        payload: {
          lessonId: id,
          startsAt: lessonToCancel.startsAt.toISOString(),
          previousStatus: lessonToCancel.status,
          refundAmountCents: refund.refunded ? refund.amountCents : null,
        },
      });

      // Coach alert row (ADR 031). Inside the same tx so a rollback also
      // rolls back the notification. The notify helper no-ops when the
      // actor is the coach.
      const coachNotificationId = await notifyCoachOfChange(tx, id, "canceled", {
        actorIsCoach: isCoach,
      });

      // ADR 036 Phase 8 Part B: response includes the applied refund +
      // post-refund balance so the UI can render a "Cancelled.
      // Refunded $X. New balance $Y." confirmation without a second
      // /me/balance round trip. On free / already-refunded lessons the
      // refund is null and the balance reflects the live total.
      const responseBalanceCents = newBalanceCents
        ?? (await getHouseholdBalance(lessonToCancel.householdId!, tx));

      return {
        cancelOutboxId,
        coachNotificationId,
        refundAmountCents: refund.refunded ? refund.amountCents : null,
        newBalanceCents: responseBalanceCents,
      };
    });

    if (!cancelResult) {
      res.status(409).json({ error: LESSON_CHANGED });
      return;
    }

    const cancelResponse: CancelLessonResponse = {
      refundAmountCents: cancelResult.refundAmountCents,
      newBalanceCents: cancelResult.newBalanceCents,
    };
    res.status(200).json(cancelResponse);
    queueCoachNotificationSend(cancelResult.coachNotificationId);
    // Reconcile Google Calendar after the response. For a cancel this will
    // delete the event if one exists; a never-synced lesson is a safe no-op.
    queueMicrotask(() => { void syncLessonToGoogle(id); });
    queueMicrotask(() => { void sendLessonEmailOutboxRow(cancelResult.cancelOutboxId); });
  }),
);

// ── PATCH /lessons/:id ────────────────────────────────────────────────────────

lessonsRouter.patch(
  "/:id",
  requireParentOrCoach,
  validate({ params: IdParamsSchema, body: UpdateLessonBodySchema }),
  asyncHandler(async (req, res) => {
    const id = req.params.id as string;
    const profileId = req.profile.id;
    const body = req.body as UpdateLessonBody;
    const isCoach = req.profile.role === "coach";

    let rawExistingLesson: typeof lessons.$inferSelect | undefined;

    if (isCoach) {
      const rows = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
      rawExistingLesson = rows[0];
      if (!rawExistingLesson) { res.status(404).json({ error: "Lesson not found" }); return; }
    } else {
      const memberRows = await db
        .select({ householdId: householdMembers.householdId, role: householdMembers.role })
        .from(householdMembers)
        .where(eq(householdMembers.profileId, profileId))
        .limit(1);
      const member = memberRows[0];
      if (!member || HOUSEHOLD_ROLE_RANK[member.role as HouseholdRole] < HOUSEHOLD_ROLE_RANK["manager"]) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
      const rows = await db
        .select()
        .from(lessons)
        .where(and(eq(lessons.id, id), eq(lessons.householdId, member.householdId)))
        .limit(1);
      rawExistingLesson = rows[0];
      if (!rawExistingLesson) { res.status(404).json({ error: "Lesson not found" }); return; }
    }
    // ADR 034: on the coach path a lesson id can resolve to an anonymized
    // row (parent path already filters by householdId so null-household
    // rows don't reach here). Return a clear 409 before the narrow runs —
    // otherwise requireLiveLessonFields would throw and surface as 500.
    if (rawExistingLesson.anonymizedAt != null) {
      res.status(409).json({ error: "lesson_anonymized" });
      return;
    }
    const existingLesson = requireLiveLessonFields(rawExistingLesson);

    if (!["pending", "approved"].includes(existingLesson.status)) {
      res.status(422).json({ error: "lesson_not_active" });
      return;
    }

    if (!isCoach && existingLesson.startsAt <= new Date()) {
      res.status(422).json({ error: "lesson_in_past" });
      return;
    }

    // Until the coach answers, a family can only cancel its request (ADR 051).
    if (!isCoach && existingLesson.status === "pending") {
      res.status(422).json({ error: "lesson_not_approved" });
      return;
    }

    const newStartsAt = body.startsAt !== undefined ? new Date(body.startsAt) : existingLesson.startsAt;
    const newDurationMinutes = (body.durationMinutes ?? existingLesson.durationMinutes) as 30 | 45 | 60;
    // Whether the reschedule changes the price (ADR 036 §2 revised, ADR
    // 043 §4): duration CAN change on reschedule. When it does, we refund
    // the old charge and write a new one pro-rated from the stored amount
    // (never recomputed at the current rate card) inside the same tx.
    const durationChanged = newDurationMinutes !== existingLesson.durationMinutes;
    const newLocationId = body.locationId ?? existingLesson.locationId;
    const isStartChanged = newStartsAt.getTime() !== existingLesson.startsAt.getTime();
    const isPoolChange = newLocationId !== existingLesson.locationId;

    // Nothing to change, so nothing to email about.
    if (!isStartChanged && !durationChanged && !isPoolChange) {
      const unchanged = await loadLessonWithSwimmers(id, existingLesson.householdId);
      if (!unchanged) { res.status(404).json({ error: "Lesson not found" }); return; }
      res.json(unchanged);
      return;
    }

    // A new pool must be shared or this family's own. Another family's home
    // pool gets the same 404 as one that doesn't exist, so an id guess reveals
    // nothing (docs/accounts.md). Skipped when the pool stays the same, so a
    // lesson at a pool that was since hidden can still change time.
    if (isPoolChange) {
      const locationRows = await db
        .select({
          householdId: lessonLocations.householdId,
          approvalStatus: lessonLocations.approvalStatus,
        })
        .from(lessonLocations)
        .where(and(eq(lessonLocations.id, newLocationId), eq(lessonLocations.isActive, true)))
        .limit(1);
      const location = locationRows[0];
      if (
        !location ||
        (location.householdId !== null && location.householdId !== existingLesson.householdId)
      ) {
        res.status(404).json({ error: "Location not found" });
        return;
      }
      if (isUnapprovedHomePool(location)) {
        res.status(422).json({ error: "home_pool_not_approved" });
        return;
      }
    }

    // Parent-only length-for-group gate (ADR 043 §2). Runs only when the
    // parent is changing the duration: a time-only move of a legacy shape
    // (e.g. a pre-cutover 2-kid 30 min) is grandfathered. Coach reschedules
    // bypass the check — Jason can reshape any lesson.
    if (!isCoach && durationChanged) {
      // No archived filter: everyone on the lesson counts toward its group
      // size, and a swimmer with an upcoming lesson can't be archived.
      const gateSwimmerRows = await db
        .select({ swimmerId: lessonSwimmers.swimmerId, birthDate: swimmers.birthDate })
        .from(lessonSwimmers)
        .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
        .where(eq(lessonSwimmers.lessonId, id));
      const parentSwimmerCount = gateSwimmerRows.length as 1 | 2 | 3 | 4;
      if (!isParentBookableLength(newDurationMinutes, parentSwimmerCount)) {
        res.status(422).json({ error: "invalid_length_for_group_size" });
        return;
      }
      const breaksAgeRule = breaksShortLessonRule(
        {
          startsAt: newStartsAt,
          durationMinutes: newDurationMinutes,
          swimmerIds: gateSwimmerRows.map((swimmer) => swimmer.swimmerId),
        },
        new Map(gateSwimmerRows.map((swimmer) => [swimmer.swimmerId, swimmer.birthDate])),
      );
      if (breaksAgeRule) {
        res.status(422).json({ error: "swimmer_needs_short_lesson" });
        return;
      }
    }
    const nowUtc = getNowUtc();

    // Compute LA calendar date — needed for the advisory lock key and computeAvailableSlots.
    const laDateParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(newStartsAt);
    const getPart = (type: string) =>
      laDateParts.find((part) => part.type === type)?.value ?? "";
    const laDateStr = `${getPart("year")}-${getPart("month")}-${getPart("day")}`;

    const [configRows, seasonRows, overrideRows] = await Promise.all([
      db.select().from(availabilityConfig).limit(1),
      db.select().from(availabilitySeasons),
      db.select().from(availabilityOverrides),
    ]);

    const config = configRows[0];
    if (!config) { res.status(503).json({ error: "Availability config not found" }); return; }

    const seasons = seasonRows.map(mapSeasonRow);
    const overrides = overrideRows.map(mapOverrideRow);

    // Coach custom time (ADR 029). Parents sending the flag are ignored.
    const isCoachOverride =
      isCoach && body.overrideWindow === true && body.startsAt !== undefined;
    if (isCoachOverride && newStartsAt.getTime() <= nowUtc.getTime()) {
      res.status(422).json({ error: "start_in_past" });
      return;
    }

    // A new length or pool needs the same notice as a new time (ADR 051). The
    // coach can change a lesson inside the window; parents cannot.
    if (!isCoach) {
      const minMs = nowUtc.getTime() + config.bookingMinAdvanceHours * 60 * 60 * 1000;
      if (newStartsAt.getTime() < minMs) {
        res
          .status(422)
          .json({ error: "too_soon", bookingMinAdvanceHours: config.bookingMinAdvanceHours });
        return;
      }
    }

    // These apply only when a new start time is requested. An override runs its
    // own checks under the day lock.
    if (isStartChanged && !isCoachOverride) {
      if (effectiveHours(laDateStr, seasons, overrides, config).length === 0) {
        res.status(422).json({ error: "not_a_lesson_day" });
        return;
      }
      if (!isCoach && isAfterBookingWindow(newStartsAt, nowUtc, config.bookingMaxAdvanceWeeks)) {
        res.status(422).json({ error: "too_far" });
        return;
      }
    }

    // Coach reschedules bypass the min-advance notice rule (ADR 029).
    const skipMinAdvance = isCoach;
    const noticeMs = config.bookingMinAdvanceHours * 60 * 60 * 1000;

    // Set when the coach moves the lesson, so the parent sees "Moved by Jason".
    // Cleared when the family moves it after that: the old time is history.
    let newMovedAt = existingLesson.movedAt;
    let newPreviousStartsAt = existingLesson.previousStartsAt;
    if (isCoach && isStartChanged) {
      newMovedAt = nowUtc;
      newPreviousStartsAt = existingLesson.startsAt;
    } else if (!isCoach && (isStartChanged || isPoolChange)) {
      newMovedAt = null;
      newPreviousStartsAt = null;
    }

    const updatedLesson = await db.transaction(async (tx) => {
      if (isPoolChange) await lockHomePoolsForBooking(tx, existingLesson.householdId);
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${"lesson-day:" + laDateStr}))`,
      );
      if (!(await lockUnchangedLesson(tx, existingLesson))) return { kind: "changed" as const };
      if (
        isPoolChange &&
        !(await arePoolsStillBookable(tx, [newLocationId], existingLesson.householdId))
      ) {
        return { kind: "pool_unavailable" as const };
      }
      // ADR 036 §2 (revised): if the reschedule changes duration, we also
      // refund the current charge and write a new one at the new price.
      // Take the household balance lock last to preserve the global acquire
      // order (ADR 051). Time-only reschedules skip the balance work entirely.
      if (durationChanged) {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${"household-balance:" + existingLesson.householdId}))`,
        );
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
          .where(and(inArray(lessons.status, ["pending", "approved"]), ne(lessons.id, id)))
          // Live pending/approved lessons — narrow per ADR 034.
          .then((rows) => rows.map(requireLiveLocationId)),
        fetchPoolClosures(tx),
        fetchPoolClosuresYearly(tx),
      ]);

      const poolClosures = selectClosuresForLocation(closureRows, newLocationId);
      const yearlyClosures = selectYearlyClosuresForLocation(yearlyClosureRows, newLocationId);

      let acceptedOverride: CoachBookingWarnings | null = null;
      if (isCoachOverride) {
        const check = checkCoachRescheduleOverride({
          startsAt: newStartsAt,
          durationMinutes: newDurationMinutes,
          locationId: newLocationId,
          laDateStr,
          nowUtc,
          config,
          seasons,
          overrides,
          blocked: blockedRows,
          driveTimes: bufferRows,
          existingLessons: existingLessonRows,
          isPoolClosed:
            poolClosures.some((closure) => closureCoversDate(closure, laDateStr)) ||
            yearlyClosures.some((rule) => yearlyClosureCoversDate(rule, laDateStr)),
          acknowledgedWarnings: body.acknowledgedWarnings ?? {},
        });
        if (check.kind === "rejected") {
          return { rejected: true as const, reason: check.reason };
        }
        if (check.kind === "warnings") {
          return { kind: "warnings" as const, warnings: check.warnings };
        }
        acceptedOverride = check.override;
      } else {
        const slotParams = {
          date: laDateStr,
          durationMinutes: newDurationMinutes,
          locationId: newLocationId,
          existingLessons: existingLessonRows.map((row) => ({
            startsAt: row.startsAt,
            durationMinutes: row.durationMinutes,
            locationId: row.locationId,
          })),
          blockedTimes: blockedRows.map((row) => ({ startsAt: row.startsAt, endsAt: row.endsAt, locationId: row.locationId })),
          poolClosures,
          yearlyClosures,
          driveTimes: bufferRows.map((row) => ({
            fromLocationId: row.fromLocationId,
            toLocationId: row.toLocationId,
            minutes: row.minutes,
            source: row.source,
          })),
          config: mapConfigRow(config),
          seasons,
          overrides,
          gcalBusyTimes: [],
          nowUtc,
          skipMinAdvance,
        };
        const slotAvailable = computeAvailableSlots(slotParams).some(
          (slot) => slot.startsAt.getTime() === newStartsAt.getTime(),
        );
        if (!slotAvailable) {
          const reason = diagnoseSlotRejection(slotParams, newStartsAt.getTime());
          return { rejected: true as const, reason };
        }
      }

      // ADR 036 §2 (revised): duration-change reprice. Only kicks in when
      // the lesson has an outstanding lesson_charge row — free_lesson
      // markers and lessons with no ledger rows (pre-Phase-4) just change
      // duration with no money movement, matching Jason's "free stays
      // free" rule.
      let priceChange: { previousCents: number; currentCents: number } | null = null;
      if (durationChanged) {
        // Find the current outstanding lesson_charge row — a lesson may
        // accumulate several lesson_charge rows over its lifetime (prior
        // reprice), but only one is outstanding at a time.
        const outstandingRows = await tx.execute<{
          id: string;
          amount_cents: number;
        }>(sql`
          SELECT charge.id, charge.amount_cents
          FROM household_balance_ledger AS charge
          LEFT JOIN household_balance_ledger AS refund
            ON refund.refund_of_ledger_id = charge.id
            AND refund.entry_type = 'refund_to_balance'
          WHERE charge.lesson_id = ${id}
            AND charge.entry_type = 'lesson_charge'
            AND refund.id IS NULL
          ORDER BY charge.created_at DESC
          LIMIT 1
        `);
        const outstanding = outstandingRows[0]
          ? {
              id: outstandingRows[0].id,
              amountCents: outstandingRows[0].amount_cents,
            }
          : null;

        if (outstanding) {
          // ADR 043 §4: pro-rate from the stored charge, never recompute at
          // the current rate card. This preserves the booking-time hourly
          // rate and any then-active per-family toggles (always_charge_
          // one_kid_rate was baked in when the lesson was first charged).
          // Math.round is a safety net; every current-card combo is exact.
          const newPriceCents = Math.round(
            (Math.abs(outstanding.amountCents) * newDurationMinutes) /
              existingLesson.durationMinutes,
          );
          const currentBalance = await getHouseholdBalance(
            existingLesson.householdId,
            tx,
          );
          // Available after refund = balance + abs(outstanding). The
          // shortfall shown to the client is the delta the household
          // would have to top up — what matters is NEW price against
          // the post-refund available total, not the raw current balance.
          const availableAfterRefund =
            currentBalance + Math.abs(outstanding.amountCents);
          if (availableAfterRefund < newPriceCents) {
            return {
              kind: "insufficient_balance" as const,
              balanceCents: availableAfterRefund,
              priceCents: newPriceCents,
            };
          }
          // Refund the old charge; write the new charge at the new price.
          // Both ride in this same tx — rollback on any later failure
          // unwinds both and leaves the money in its original state.
          await refundLessonCharge(tx, {
            householdId: existingLesson.householdId,
            lessonId: id,
            actorId: profileId,
          });
          await applyLedgerEntry(tx, {
            entryType: "lesson_charge",
            householdId: existingLesson.householdId,
            actorId: profileId,
            lessonId: id,
            amountCents: -newPriceCents,
          });
          priceChange = {
            previousCents: Math.abs(outstanding.amountCents),
            currentCents: newPriceCents,
          };
        }
        // No outstanding charge → free_lesson marker or pre-Phase-4 row.
        // Duration changes but no money moves (Jason's "free stays free").
      }

      let newStatus = existingLesson!.status;
      let newApprovedAt: Date | null = existingLesson!.approvedAt;
      let newApprovedBy: string | null = existingLesson!.approvedBy;
      let newExpiresAt: Date | null = existingLesson!.expiresAt;

      if (isCoach) {
        // Coach reschedule: lesson keeps its current status (approved stays approved).
        // Only update expiresAt for pending lessons whose time is being moved.
        if (body.startsAt !== undefined && existingLesson!.status === "pending") {
          newExpiresAt = new Date(newStartsAt.getTime() - noticeMs);
        }
      } else if (body.locationId !== undefined && body.locationId !== existingLesson!.locationId) {
        const approval = await needsApproval(existingLesson!.householdId, newLocationId, tx);
        if (approval) {
          newStatus = "pending";
          newExpiresAt = new Date(newStartsAt.getTime() - noticeMs);
          newApprovedAt = null;
          newApprovedBy = null;
        } else {
          newStatus = "approved";
          newApprovedAt = new Date();
          newApprovedBy = null;
          newExpiresAt = null;
        }
      } else if (body.startsAt !== undefined && existingLesson!.status === "pending") {
        newExpiresAt = new Date(newStartsAt.getTime() - noticeMs);
      }

      const updatedRows = await tx
        .update(lessons)
        .set({
          startsAt: newStartsAt,
          durationMinutes: newDurationMinutes,
          locationId: newLocationId,
          status: newStatus,
          approvedAt: newApprovedAt,
          approvedBy: newApprovedBy,
          expiresAt: newExpiresAt,
          movedAt: newMovedAt,
          previousStartsAt: newPreviousStartsAt,
        })
        .where(eq(lessons.id, id))
        .returning();

      const updated = updatedRows[0];
      if (!updated) return null;

      // The record of which limits the coach set aside. Written only once the
      // move has gone through: the balance check above returns without rolling
      // back, so an earlier insert would log a move that never happened.
      if (acceptedOverride !== null) {
        await tx.insert(householdAuditLog).values({
          householdId: existingLesson.householdId,
          actorId: profileId,
          action: "lesson_moved_by_coach",
          payload: {
            lessonId: id,
            locationId: newLocationId,
            previousStartsAt: existingLesson.startsAt.toISOString(),
            startsAt: newStartsAt.toISOString(),
            durationMinutes: newDurationMinutes,
            override: acceptedOverride,
          },
        });
      } else {
        // Every other move, by the coach or the family.
        await tx.insert(householdAuditLog).values({
          householdId: existingLesson.householdId,
          actorId: profileId,
          action: isCoach ? "lesson_rescheduled_by_coach" : "lesson_rescheduled_by_family",
          payload: {
            lessonId: id,
            previousStartsAt: existingLesson.startsAt.toISOString(),
            previousLocationId: existingLesson.locationId,
            previousDurationMinutes: existingLesson.durationMinutes,
            startsAt: newStartsAt.toISOString(),
            locationId: newLocationId,
            durationMinutes: newDurationMinutes,
          },
        });
      }

      // Parent booking email outbox (ADR 028). The approved→pending
      // parent-reschedule case emits TWO rows so the old invite is cleaned
      // out of the calendar app and the new slot is announced as pending.
      // Every other reschedule emits one lesson_rescheduled row.
      const droppedTrust =
        existingLesson!.status === "approved" && newStatus === "pending";
      const outboxIds: string[] = [];
      if (droppedTrust) {
        outboxIds.push(
          await enqueueLessonEmail(tx, {
            lessonId: id,
            event: "lesson_canceled",
            actorRole: isCoach ? "coach" : "parent",
            describe: {
              startsAt: existingLesson!.startsAt,
              durationMinutes: existingLesson!.durationMinutes,
              locationId: existingLesson!.locationId,
              expiresAt: existingLesson!.expiresAt,
            },
          }),
        );
        outboxIds.push(
          await enqueueLessonEmail(tx, {
            lessonId: id,
            event: "booking_requested",
            actorRole: isCoach ? "coach" : "parent",
          }),
        );
      } else {
        outboxIds.push(
          await enqueueLessonEmail(tx, {
            lessonId: id,
            event: "lesson_rescheduled",
            actorRole: isCoach ? "coach" : "parent",
            changedFrom: {
              startsAt: existingLesson.startsAt,
              durationMinutes: existingLesson.durationMinutes,
              locationId: existingLesson.locationId,
              price: priceChange,
            },
          }),
        );
      }

      // Coach alert row (ADR 031). Written in the same tx as the lesson
      // update so a rollback also rolls back the notification. No-op when
      // the actor is the coach.
      const coachNotificationId = await notifyCoachOfChange(tx, id, "rescheduled", {
        actorIsCoach: isCoach,
        previousStartsAt: existingLesson!.startsAt,
      });

      return { updated, outboxIds, coachNotificationId };
    });

    if (!updatedLesson) {
      res.status(404).json({ error: "Lesson not found" });
      return;
    }
    if ("rejected" in updatedLesson) {
      req.log.warn(
        {
          event: "slot_unavailable",
          route: "PATCH /lessons/:id",
          reason: updatedLesson.reason,
          lessonId: id,
          role: isCoach ? "coach" : "parent",
          startsAt: newStartsAt.toISOString(),
          durationMinutes: newDurationMinutes,
          locationId: newLocationId,
        },
        "slot rejected on reschedule recheck",
      );
      const code = updatedLesson.reason === "pool_closed" ? "pool_closed" : "slot_unavailable";
      res.status(422).json({ error: code });
      return;
    }
    if ("kind" in updatedLesson && updatedLesson.kind === "changed") {
      res.status(409).json({ error: LESSON_CHANGED });
      return;
    }
    if ("kind" in updatedLesson && updatedLesson.kind === "pool_unavailable") {
      res.status(422).json({ error: "pool_unavailable" });
      return;
    }
    if ("kind" in updatedLesson && updatedLesson.kind === "warnings") {
      const warningsBody: CoachCreateLessonWarningsResponse = {
        error: "warnings_not_acknowledged",
        warnings: updatedLesson.warnings,
      };
      res.status(409).json(warningsBody);
      return;
    }
    if ("kind" in updatedLesson && updatedLesson.kind === "insufficient_balance") {
      res.status(422).json({
        error: "insufficient_balance",
        balanceCents: updatedLesson.balanceCents,
        priceCents: updatedLesson.priceCents,
        shortfallCents: updatedLesson.priceCents - updatedLesson.balanceCents,
      });
      return;
    }
    const rescheduleOutboxIds = updatedLesson.outboxIds;
    queueCoachNotificationSend(updatedLesson.coachNotificationId);

    const result = isCoach
      ? await loadLessonWithSwimmers(id)
      : await loadLessonWithSwimmers(id, existingLesson.householdId);
    if (!result) { res.status(404).json({ error: "Lesson not found" }); return; }
    res.json(result);
    // Reconcile Google Calendar after the response. Covers reschedule from
    // either role path, and transparently handles the status transitions a
    // parent reschedule can trigger (approved → pending re-check).
    queueMicrotask(() => { void syncLessonToGoogle(id); });
    for (const outboxId of rescheduleOutboxIds) {
      queueMicrotask(() => { void sendLessonEmailOutboxRow(outboxId); });
    }
  }),
);

// ── Helper: load lesson with swimmers ─────────────────────────────────────────

// When called from a parent-facing route, always pass householdId to scope
// the query to the caller's household and prevent cross-household data access.
// Coach routes may omit it to load any lesson by ID.
export async function loadLessonWithSwimmers(
  lessonId: string,
  householdId?: string,
): Promise<LessonResponse | null> {
  const lessonRows = await db
    .select()
    .from(lessons)
    .where(
      householdId !== undefined
        ? and(eq(lessons.id, lessonId), eq(lessons.householdId, householdId))
        : eq(lessons.id, lessonId),
    )
    .limit(1);

  const rawLesson = lessonRows[0];
  if (!rawLesson) return null;
  // ADR 034: `loadLessonWithSwimmers` is used by live-lesson response paths
  // (parent/coach GET + POST /lessons response). Narrow identity columns.
  const lesson = requireLiveLessonFields(rawLesson);

  const [swimmerRows, chargeAmountCents] = await Promise.all([
    db
      .select({ swimmerId: lessonSwimmers.swimmerId, firstName: swimmers.firstName, lastName: swimmers.lastName })
      .from(lessonSwimmers)
      .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
      .where(eq(lessonSwimmers.lessonId, lessonId)),
    // ADR 036 Phase 8 Part B: lesson detail/response carries the
    // current outstanding charge so the coach and parent UIs can show
    // the refund amount in a cancel/decline/no-show confirmation.
    // Scoped to the lesson's household so a mistargeted call can't
    // surface another household's charge. null = free lesson or
    // already-refunded.
    getLessonOutstandingChargeCents(lessonId, lesson.householdId),
  ]);

  return {
    id: lesson.id,
    householdId: lesson.householdId,
    locationId: lesson.locationId,
    startsAt: lesson.startsAt.toISOString(),
    durationMinutes: lesson.durationMinutes as 30 | 45 | 60,
    type: lesson.type,
    status: lesson.status,
    swimmers: swimmerRows.map((row) => ({
      swimmerId: row.swimmerId,
      firstName: row.firstName,
      lastName: row.lastName,
    })),
    expiresAt: lesson.expiresAt?.toISOString() ?? null,
    approvedAt: lesson.approvedAt?.toISOString() ?? null,
    declinedAt: lesson.declinedAt?.toISOString() ?? null,
    declineReason: lesson.declineReason ?? null,
    movedAt: lesson.movedAt?.toISOString() ?? null,
    previousStartsAt: lesson.previousStartsAt?.toISOString() ?? null,
    createdAt: lesson.createdAt.toISOString(),
    chargeAmountCents,
  };
}

// ── Range availability helpers ────────────────────────────────────────────────

function addDaysToDate(dateStr: string, days: number): string {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function getRangeDays(view: "week" | "month", date: string): string[] {
  if (view === "week") {
    const isoDay = getISODayOfWeek(date);
    const monday = addDaysToDate(date, 1 - isoDay);
    return Array.from({ length: 7 }, (_, index) => addDaysToDate(monday, index));
  }
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const firstOfMonth = `${year}-${String(month).padStart(2, "0")}-01`;
  const lastOfMonth = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const gridStart = addDaysToDate(firstOfMonth, 1 - getISODayOfWeek(firstOfMonth));
  const gridEnd = addDaysToDate(lastOfMonth, 7 - getISODayOfWeek(lastOfMonth));
  const result: string[] = [];
  let current = gridStart;
  while (current <= gridEnd) {
    result.push(current);
    current = addDaysToDate(current, 1);
  }
  return result;
}

function computeDayState(
  date: string,
  isTeachingDay: boolean,
  todayDateLA: string,
  maxAdvanceDateLA: string,
): DayState {
  if (!isTeachingDay) return "closed";
  if (date < todayDateLA) return "past";
  if (date > maxAdvanceDateLA) return "not_open_yet";
  return "open";
}
