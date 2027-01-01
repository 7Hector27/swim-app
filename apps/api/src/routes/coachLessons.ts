import { Router } from "express";
import { and, asc, desc, eq, inArray, lt, max, or, sql } from "drizzle-orm";
import type {
  CoachBatchApproveResponse,
  CoachBookingWarnings,
  CoachCreateLessonBody,
  CoachCreateLessonWarningsResponse,
  CoachHouseholdSearchQuery,
  CoachHouseholdSearchResponse,
  CoachHouseholdSearchResult,
  CoachHouseholdSearchSwimmer,
  CoachLessonDetail,
  CoachLessonDetailBooking,
  CoachLessonDetailFamily,
  CoachLessonDetailSwimmer,
  CoachLessonSwimmer,
  CoachListLessonsQuery,
  CoachNoteResponse,
  CoachScheduleItem,
  CoachScheduleLessonItem,
  CoachScheduleQuery,
  CoachWeekScheduleQuery,
  CoachWeekScheduleResponse,
  DeclineLessonBody,
  LessonResponse,
  LessonSwimmer,
} from "@swim-app/shared";
import {
  COACH_HOUSEHOLD_SEARCH_MIN_LENGTH,
  CoachCreateLessonBodySchema,
  CoachHouseholdSearchQuerySchema,
  CoachListLessonsQuerySchema,
  CoachScheduleQuerySchema,
  CoachWeekScheduleQuerySchema,
  DeclineLessonBodySchema,
  MarkNoShowBodySchema,
  UndoNoShowBodySchema,
  approximatePrivateHours,
  closureCoversDate,
  yearlyClosureCoversDate,
  priceForLesson,
  type LessonDurationMinutes,
  type SwimmerCount,
} from "@swim-app/shared";
import { db } from "../db/client";
import { areSwimmersStillActive } from "../db/queries";
import { requireLiveLessonFields, requireLiveLocationId } from "../db/liveLesson";
import {
  availabilityConfig,
  availabilityOverrides,
  availabilitySeasons,
  blockedTimes,
  bookingBatches,
  clubs,
  coachNotes,
  evaluationSessions,
  householdAuditLog,
  householdBalanceLedger,
  householdMembers,
  households,
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  poolDriveTimes,
  profiles,
  skillRatings,
  swimmers,
  swimmerClubs,
} from "../db/schema";
import type { BatchEmailLesson, BatchEmailPayload } from "../services/emails/batchTypes";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import { mapConfigRow, mapSeasonRow, mapOverrideRow } from "../lib/availabilityMappers";
import { effectiveHours } from "../lib/effectiveHours";
import { computeCoachBookingWarnings } from "../lib/coachBookingWarnings";
import { nowUtc as getNowUtc } from "../lib/clock";
import { buildCalendarTokenForLessons } from "../lib/calendarToken";
import {
  notifyBookingCreated,
  notifyLessonApproved,
  notifyLessonDeclined,
  queueCoachNotificationSend,
} from "../lib/lessonApproval";
import { isUnapprovedHomePool } from "../lib/homePoolApproval";
import { arePoolsStillBookable, lockHomePoolsForBooking } from "../lib/homePoolLessons";
import { LESSON_CHANGED, lockLessons, lockUnchangedLesson } from "../lib/lockLesson";
import { autoMoveOneLesson } from "../services/poolAutoMove";
import { syncLessonToGoogle } from "../services/googleCalendarSync";
import { loadEmailLocations } from "../services/emails/lessonLocations";
import { enqueueLessonEmail } from "../services/emails/outbox";
import { sendLessonEmailOutboxRow } from "../services/emails/sender";
import {
  applyLedgerEntry,
  getHouseholdBalance,
  getLessonOutstandingChargeCents,
  refundLessonCharge,
  refundLessonsForStatusChange,
  SYSTEM_ACTOR_ID,
} from "../services/balance";
import {
  fetchPoolClosures,
  fetchPoolClosuresYearly,
  selectClosuresForLocation,
  selectYearlyClosuresForLocation,
} from "../lib/availabilityQueries";
import { z } from "zod";

export const coachLessonsRouter = Router();

// ── latest-focus loader ───────────────────────────────────────────────────────

interface LatestFocusRow {
  swimmerId: string;
  coachingPriority: string;
  sessionDate: string;
}

// Latest non-null `coaching_priority` per swimmer, keyed to the given set.
// DISTINCT ON picks the most recent session by `created_at` so the value
// matches the swimmer progress page's "Current focus" secondary line
// (coachSwimmers GET /swimmers/:id/timeline sorts items by createdAt desc
// and the page reads the first coaching_priority entry). The `id` tiebreak
// handles rows inserted in the same transaction. We surface `session_date`
// in the payload — not the ordering key — because the UI prints the eval's
// date, not the row-insert timestamp.
async function fetchLatestFocus(swimmerIds: string[]): Promise<LatestFocusRow[]> {
  if (swimmerIds.length === 0) return [];
  const rows = await db.execute<{
    swimmer_id: string;
    coaching_priority: string;
    session_date: string;
  }>(sql`
    SELECT DISTINCT ON (${evaluationSessions.swimmerId})
      ${evaluationSessions.swimmerId} AS swimmer_id,
      ${evaluationSessions.coachingPriority} AS coaching_priority,
      to_char(${evaluationSessions.sessionDate}, 'YYYY-MM-DD') AS session_date
    FROM ${evaluationSessions}
    WHERE ${evaluationSessions.swimmerId} IN (${sql.join(
      swimmerIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    )})
      AND ${evaluationSessions.coachingPriority} IS NOT NULL
    ORDER BY
      ${evaluationSessions.swimmerId},
      ${evaluationSessions.createdAt} DESC,
      ${evaluationSessions.id} DESC
  `);
  const out: LatestFocusRow[] = [];
  for (const row of rows) {
    out.push({
      swimmerId: row.swimmer_id,
      coachingPriority: row.coaching_priority,
      sessionDate: row.session_date,
    });
  }
  return out;
}

// ── GET /coach/schedule ───────────────────────────────────────────────────────

coachLessonsRouter.get(
  "/schedule",
  validate({ query: CoachScheduleQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as CoachScheduleQuery;
    const date = query.date;

    // 1. Load lessons for this LA day with their location names. All lesson
    // statuses are returned so past days show their real end state
    // (completed, canceled, no_show, declined, expired) with each row
    // tappable through to /coach/lessons/[id]. The planning subset used for
    // travel buffers and open slots stays limited to pending/approved below.
    // LEFT JOIN on lessonLocations because anonymized rows (ADR 034) have
    // locationId NULL; those come through with locationName=null and the
    // mapping below branches on anonymizedAt to surface "Deleted family"
    // and the locationSnapshot instead.
    const lessonRows = await db
      .select({
        id: lessons.id,
        householdId: lessons.householdId,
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
        anonymizedAt: lessons.anonymizedAt,
        locationSnapshot: lessons.locationSnapshot,
        swimmerCount: lessons.swimmerCount,
      })
      .from(lessons)
      .leftJoin(lessonLocations, eq(lessons.locationId, lessonLocations.id))
      .where(
        sql`date_trunc('day', ${lessons.startsAt} AT TIME ZONE 'America/Los_Angeles') = ${date}::date`,
      )
      .orderBy(asc(lessons.startsAt));

    // Planning subset: pending + approved only. Travel buffers between
    // these rows render on the schedule; terminal-status lessons never
    // generate buffers (they're history, not planning). Pending/approved
    // rows are always live (anonymized rows are in terminal statuses) so
    // narrow per ADR 034.
    const planningLessonRows = lessonRows
      .filter((row) => row.status === "pending" || row.status === "approved")
      .map(requireLiveLessonFields);

    const lessonIds = lessonRows.map((row) => row.id);

    // 2. Load swimmers for those lessons (with club names, left-join deduplicated).
    const rawSwimmerRows =
      lessonIds.length > 0
        ? await db
            .select({
              lessonId: lessonSwimmers.lessonId,
              swimmerId: lessonSwimmers.swimmerId,
              firstName: swimmers.firstName,
              lastName: swimmers.lastName,
              clubName: clubs.name,
              otherClubName: swimmerClubs.otherClubName,
            })
            .from(lessonSwimmers)
            .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
            .leftJoin(swimmerClubs, eq(swimmers.id, swimmerClubs.swimmerId))
            .leftJoin(clubs, eq(swimmerClubs.clubId, clubs.id))
            .where(inArray(lessonSwimmers.lessonId, lessonIds))
        : [];

    // Deduplicate: one row per lessonId+swimmerId (take first club found).
    const swimmersByLesson = new Map<string, CoachLessonSwimmer[]>();
    const seenSwimmerKeys = new Set<string>();
    for (const row of rawSwimmerRows) {
      const key = `${row.lessonId}:${row.swimmerId}`;
      if (!seenSwimmerKeys.has(key)) {
        seenSwimmerKeys.add(key);
        const list = swimmersByLesson.get(row.lessonId) ?? [];
        list.push({
          swimmerId: row.swimmerId,
          firstName: row.firstName,
          lastName: row.lastName,
          clubName: row.clubName ?? row.otherClubName ?? null,
        });
        swimmersByLesson.set(row.lessonId, list);
      }
    }

    const allSwimmerIds = Array.from(
      new Set(rawSwimmerRows.map((row) => row.swimmerId)),
    );

    // 3. Load config + drive-time buffers + closures + last-focus.
    // Config powers the drive-time buffer math; drive-time rows feed the
    // travel buffer; closures feed the Pool-closed badge; lastFocus is the
    // per-swimmer most recent non-null coaching_priority attached to each
    // CoachLessonSwimmer entry.
    const [configRows, bufferRows, closureRows, lastFocusRows] =
      await Promise.all([
        db.select().from(availabilityConfig).limit(1),
        db.select().from(poolDriveTimes),
        fetchPoolClosures(),
        allSwimmerIds.length > 0 ? fetchLatestFocus(allSwimmerIds) : Promise.resolve([]),
      ]);

    // Availability config is required for drive-time buffer math. Matches
    // the 503 pattern in parentHomePools and other routes — silently
    // defaulting to 0 buffer would hide a broken install.
    if (!configRows[0]) {
      res.status(503).json({ error: "Availability config not found" });
      return;
    }
    const driveTimeBufferMinutes = configRows[0].driveTimeBufferMinutes;

    const focusBySwimmer = new Map(
      lastFocusRows.map((row) => [row.swimmerId, row] as const),
    );
    for (const [, list] of swimmersByLesson) {
      for (const swimmer of list) {
        const focus = focusBySwimmer.get(swimmer.swimmerId);
        swimmer.lastFocus = focus
          ? { coachingPriority: focus.coachingPriority, sessionDate: focus.sessionDate }
          : null;
      }
    }

    // 4. Build schedule items.
    const items: CoachScheduleItem[] = [];

    // Add lesson items. Anonymized rows (ADR 034) surface as "Deleted
    // family" with the location snapshot standing in for locationName.
    // Exception: hide anonymized rows that ended in canceled/declined —
    // once the household is gone there is no coach action left on a
    // never-happened slot, so suppress the card entirely. Past
    // anonymized rows (completed, no_show) stay visible so the archive
    // still shows a slot ran, just with "Deleted family" in place of
    // the identity.
    // A lesson lands with `poolClosed: true` when a closure covers its LA
    // calendar date at its own pool. The day view is already scoped to
    // `date`, so this is a straight locationId + date check against the
    // closures loaded above.
    function isLessonPoolClosed(locationId: string | null): boolean {
      if (locationId === null) return false;
      return closureRows.some(
        (closure) =>
          closure.locationId === locationId &&
          closureCoversDate(
            { startDate: closure.startDate, endDate: closure.endDate },
            date,
          ),
      );
    }

    for (const row of lessonRows) {
      const anonymized = row.anonymizedAt != null;
      if (anonymized && (row.status === "canceled" || row.status === "declined")) {
        continue;
      }
      const coachLessonResponse = {
        id: row.id,
        householdId: row.householdId,
        locationId: row.locationId,
        startsAt: row.startsAt.toISOString(),
        durationMinutes: row.durationMinutes as 30 | 45 | 60,
        type: row.type,
        status: row.status,
        swimmers: anonymized ? [] : swimmersByLesson.get(row.id) ?? [],
        expiresAt: row.expiresAt?.toISOString() ?? null,
        approvedAt: row.approvedAt?.toISOString() ?? null,
        declinedAt: row.declinedAt?.toISOString() ?? null,
        declineReason: anonymized ? null : row.declineReason ?? null,
        movedAt: row.movedAt?.toISOString() ?? null,
        previousStartsAt: row.previousStartsAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        anonymizedAt: row.anonymizedAt?.toISOString() ?? null,
        locationSnapshot: row.locationSnapshot ?? null,
        swimmerCount: row.swimmerCount ?? null,
      };
      const poolClosed = isLessonPoolClosed(row.locationId);
      items.push({
        type: "lesson",
        lesson: coachLessonResponse,
        locationName: anonymized ? row.locationSnapshot ?? "" : row.locationName ?? "",
        isHomePool: !anonymized && row.locationHouseholdId !== null,
        locationAddress: anonymized ? null : row.locationAddress ?? null,
        locationCity: anonymized ? null : row.locationCity ?? null,
        locationState: anonymized ? null : row.locationState ?? null,
        locationZip: anonymized ? null : row.locationZip ?? null,
        householdId: row.householdId,
        ...(anonymized && { householdName: "Deleted family" }),
        ...(poolClosed && { poolClosed: true }),
      });
    }

    // Insert travel buffer items between consecutive pending/approved
    // lessons at different locations. Terminal-status lessons (canceled,
    // declined, expired, no_show, completed) are excluded here so the
    // schedule never renders buffers around history rows.
    for (let index = 0; index < planningLessonRows.length - 1; index++) {
      const current = planningLessonRows[index]!;
      const next = planningLessonRows[index + 1]!;

      if (current.locationId === next.locationId) continue;

      const currentEnd = new Date(current.startsAt.getTime() + current.durationMinutes * 60_000);
      const nextStart = next.startsAt;

      // Find buffer override or use default 30 min.
      const bufferOverride = bufferRows.find(
        (row) => row.fromLocationId === current.locationId && row.toLocationId === next.locationId,
      );
      // 'google' rows need the coach's drive-time buffer applied at read time;
      // 'manual' rows are used as entered; no row → 30-min default (ADR 044).
      const bufferMinutes =
        bufferOverride === undefined
          ? 30
          : bufferOverride.source === "google"
            ? bufferOverride.minutes + driveTimeBufferMinutes
            : bufferOverride.minutes;
      const bufferEnd = new Date(currentEnd.getTime() + bufferMinutes * 60_000);

      // Only insert if the buffer window doesn't exceed the next lesson's start.
      if (bufferEnd.getTime() <= nextStart.getTime()) {
        items.push({
          type: "travel_buffer",
          startsAt: currentEnd.toISOString(),
          endsAt: bufferEnd.toISOString(),
          // Planning rows are live (pending/approved) + narrowed above, so
          // the LEFT JOIN resolved locationName at runtime. Non-null assertion.
          fromLocationName: current.locationName!,
          toLocationName: next.locationName!,
        });
      }
    }

    // 5. Sort all items by start time numerically. The schedule UI pulls
    // per-day teaching windows from /coach/availability-preview — the
    // schedule endpoint stays item-shaped so the dashboard can keep
    // reading it as a flat array.
    items.sort((itemA, itemB) => {
      const getStart = (item: CoachScheduleItem) =>
        new Date(item.type === "lesson" ? item.lesson.startsAt : item.startsAt).getTime();
      return getStart(itemA) - getStart(itemB);
    });

    res.json(items);
  }),
);

// ── GET /coach/schedule/week ──────────────────────────────────────────────────

coachLessonsRouter.get(
  "/schedule/week",
  validate({ query: CoachWeekScheduleQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as CoachWeekScheduleQuery;
    const startDate = query.startDate;

    // Parse the startDate into year/month/day integers for UTC arithmetic.
    const [yearStr, monthStr, dayStr] = startDate.split("-");
    const year = parseInt(yearStr!, 10);
    const month = parseInt(monthStr!, 10);
    const day = parseInt(dayStr!, 10);

    // Build 7 date strings (startDate + 0..6 days) using UTC arithmetic.
    const dateStrings: string[] = Array.from({ length: 7 }, (_, index) =>
      new Date(Date.UTC(year, month - 1, day + index)).toISOString().slice(0, 10),
    );

    const endDate = dateStrings[6]!;

    // 1. Load all lessons for the 7-day window in one query. All statuses
    // are returned so past weeks show lessons in their real end state
    // (completed, canceled, no_show, declined, expired) with each card
    // tappable through to /coach/lessons/[id].
    // LEFT JOIN on lessonLocations — anonymized rows (ADR 034) have
    // locationId NULL and still need to appear on past-week views with
    // "Deleted family" + the locationSnapshot.
    const lessonRows = await db
      .select({
        id: lessons.id,
        householdId: lessons.householdId,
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
        anonymizedAt: lessons.anonymizedAt,
        locationSnapshot: lessons.locationSnapshot,
        swimmerCount: lessons.swimmerCount,
      })
      .from(lessons)
      .leftJoin(lessonLocations, eq(lessons.locationId, lessonLocations.id))
      .where(
        and(
          sql`date_trunc('day', ${lessons.startsAt} AT TIME ZONE 'America/Los_Angeles') >= ${startDate}::date`,
          sql`date_trunc('day', ${lessons.startsAt} AT TIME ZONE 'America/Los_Angeles') < ${endDate}::date + interval '1 day'`,
        ),
      )
      .orderBy(asc(lessons.startsAt));

    const lessonIds = lessonRows.map((row) => row.id);

    // 2. Load swimmers for those lessons (with club names, deduplicated).
    const rawSwimmerRows =
      lessonIds.length > 0
        ? await db
            .select({
              lessonId: lessonSwimmers.lessonId,
              swimmerId: lessonSwimmers.swimmerId,
              firstName: swimmers.firstName,
              lastName: swimmers.lastName,
              clubName: clubs.name,
              otherClubName: swimmerClubs.otherClubName,
            })
            .from(lessonSwimmers)
            .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
            .leftJoin(swimmerClubs, eq(swimmers.id, swimmerClubs.swimmerId))
            .leftJoin(clubs, eq(swimmerClubs.clubId, clubs.id))
            .where(inArray(lessonSwimmers.lessonId, lessonIds))
        : [];

    // Deduplicate: one row per lessonId+swimmerId (take first club found).
    const swimmersByLesson = new Map<string, CoachLessonSwimmer[]>();
    const seenSwimmerKeys = new Set<string>();
    for (const row of rawSwimmerRows) {
      const key = `${row.lessonId}:${row.swimmerId}`;
      if (!seenSwimmerKeys.has(key)) {
        seenSwimmerKeys.add(key);
        const list = swimmersByLesson.get(row.lessonId) ?? [];
        list.push({
          swimmerId: row.swimmerId,
          firstName: row.firstName,
          lastName: row.lastName,
          clubName: row.clubName ?? row.otherClubName ?? null,
        });
        swimmersByLesson.set(row.lessonId, list);
      }
    }

    // Pool closures covering any day in this week; filtered per lesson by
    // (locationId, laDate) inside the loop below. Fetched outside the loop
    // so the N lessons share the single pre-sorted set.
    //
    // Season/override/config power the per-day `teachingWindows` the UI
    // reads for Not-available shading and for computing open-block gaps
    // (effectiveHours resolves overrides → seasons → defaults).
    //
    // `lastFocusRows` is the per-swimmer latest-non-null coaching_priority
    // across every swimmer appearing on this week. One DISTINCT ON scan
    // keyed to the week's swimmer set; attached to each CoachLessonSwimmer
    // below. Skipped when the week has no swimmers so an empty IN () never
    // hits the planner.
    const allSwimmerIds = Array.from(
      new Set(rawSwimmerRows.map((row) => row.swimmerId)),
    );
    const [closureRows, seasonRows, overrideRows, configRows, lastFocusRows] =
      await Promise.all([
        fetchPoolClosures(),
        db.select().from(availabilitySeasons),
        db.select().from(availabilityOverrides),
        db.select().from(availabilityConfig).limit(1),
        allSwimmerIds.length > 0 ? fetchLatestFocus(allSwimmerIds) : Promise.resolve([]),
      ]);
    const seasons = seasonRows.map(mapSeasonRow);
    const overrides = overrideRows.map(mapOverrideRow);
    const defaults = configRows[0] ? mapConfigRow(configRows[0]) : null;
    const focusBySwimmer = new Map(
      lastFocusRows.map((row) => [row.swimmerId, row] as const),
    );

    // Attach lastFocus onto each swimmer entry we already deduplicated above.
    for (const [, list] of swimmersByLesson) {
      for (const swimmer of list) {
        const focus = focusBySwimmer.get(swimmer.swimmerId);
        swimmer.lastFocus = focus
          ? { coachingPriority: focus.coachingPriority, sessionDate: focus.sessionDate }
          : null;
      }
    }

    // 3. Group lessons by LA calendar date.
    const itemsByDate = new Map<string, CoachScheduleLessonItem[]>();
    for (const dateStr of dateStrings) {
      itemsByDate.set(dateStr, []);
    }

    for (const row of lessonRows) {
      // Determine the LA calendar date for this lesson.
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(row.startsAt);

      const partMap: Record<string, string> = {};
      for (const part of parts) {
        partMap[part.type] = part.value;
      }
      const laDate = `${partMap["year"]!}-${partMap["month"]!}-${partMap["day"]!}`;

      const dayItems = itemsByDate.get(laDate);
      if (dayItems !== undefined) {
        // ADR 034: anonymized past-week rows show "Deleted family" and the
        // location snapshot instead of real family/location data.
        const anonymized = row.anonymizedAt != null;
        // Hide anonymized rows whose final status is canceled/declined —
        // after a deletion there's no action left on a never-happened
        // slot. Past anonymized rows (completed, no_show) stay visible
        // so the week archive still shows a slot ran.
        if (anonymized && (row.status === "canceled" || row.status === "declined")) {
          continue;
        }
        const poolClosed =
          row.locationId !== null &&
          closureRows.some(
            (closure) =>
              closure.locationId === row.locationId &&
              closureCoversDate(
                { startDate: closure.startDate, endDate: closure.endDate },
                laDate,
              ),
          );
        dayItems.push({
          type: "lesson",
          lesson: {
            id: row.id,
            householdId: row.householdId,
            locationId: row.locationId,
            startsAt: row.startsAt.toISOString(),
            durationMinutes: row.durationMinutes as 30 | 45 | 60,
            type: row.type,
            status: row.status,
            swimmers: anonymized ? [] : swimmersByLesson.get(row.id) ?? [],
            expiresAt: row.expiresAt?.toISOString() ?? null,
            approvedAt: row.approvedAt?.toISOString() ?? null,
            declinedAt: row.declinedAt?.toISOString() ?? null,
            declineReason: anonymized ? null : row.declineReason ?? null,
            movedAt: row.movedAt?.toISOString() ?? null,
            previousStartsAt: row.previousStartsAt?.toISOString() ?? null,
            createdAt: row.createdAt.toISOString(),
            anonymizedAt: row.anonymizedAt?.toISOString() ?? null,
            locationSnapshot: row.locationSnapshot ?? null,
            swimmerCount: row.swimmerCount ?? null,
          },
          locationName: anonymized ? row.locationSnapshot ?? "" : row.locationName ?? "",
          isHomePool: !anonymized && row.locationHouseholdId !== null,
          locationAddress: anonymized ? null : row.locationAddress ?? null,
          locationCity: anonymized ? null : row.locationCity ?? null,
          locationState: anonymized ? null : row.locationState ?? null,
          locationZip: anonymized ? null : row.locationZip ?? null,
          householdId: row.householdId,
          ...(anonymized && { householdName: "Deleted family" }),
          ...(poolClosed && { poolClosed: true }),
        });
      }
    }

    // 4. Build response with all 7 days.
    const body: CoachWeekScheduleResponse = {
      days: dateStrings.map((dateStr) => ({
        date: dateStr,
        items: itemsByDate.get(dateStr) ?? [],
        teachingWindows: effectiveHours(dateStr, seasons, overrides, defaults),
      })),
    };

    res.json(body);
  }),
);

// ── GET /coach/lessons ────────────────────────────────────────────────────────

coachLessonsRouter.get(
  "/lessons",
  validate({ query: CoachListLessonsQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as CoachListLessonsQuery;

    // Lazy expiry safety net: expire any pending lessons past their deadline
    // in case the cron hasn't run recently. The outbox write for each
    // expired lesson lives in the same transaction so neither the status
    // change nor the parent email can be lost mid-flight (ADR 028).
    const now = new Date();
    const { expired: expiredRows, outboxIds: expiredOutboxIds } = await db.transaction(
      async (tx) => {
        await lockLessons(tx, and(eq(lessons.status, "pending"), lt(lessons.expiresAt, now)));
        const rows = await tx
          .update(lessons)
          .set({ status: "expired" })
          .where(and(eq(lessons.status, "pending"), lt(lessons.expiresAt, now)))
          .returning({
            id: lessons.id,
            householdId: lessons.householdId,
          });

        // ADR 036 §4: expired-pending refunds in the same tx as the status
        // change. Mirrors the cron's expire-and-refund — a lazy expiry
        // triggered by a coach GET must not silently skip the refund that
        // the cron would have written. refundLessonsForStatusChange
        // locks each distinct household in sorted order and short-
        // circuits free / pre-Phase-4 rows, so one call covers the
        // whole batch; all refunds attribute to SYSTEM_ACTOR_ID.
        const toRefund = rows.flatMap((row) =>
          row.householdId !== null
            ? [{ lessonId: row.id, householdId: row.householdId }]
            : [],
        );
        const refundByLessonId = await refundLessonsForStatusChange(tx, {
          lessons: toRefund,
          actorId: SYSTEM_ACTOR_ID,
        });

        // All refunds have landed; cache the post-refund balance once
        // per household so a batch with N lessons in the same household
        // issues one SELECT, not N. The in-tx balance is stable here —
        // refundLessonsForStatusChange returns after the last ledger
        // insert and no further balance writes happen in this block.
        const balanceByHouseholdId = new Map<string, number>();
        async function balanceFor(householdId: string): Promise<number> {
          const cached = balanceByHouseholdId.get(householdId);
          if (cached !== undefined) return cached;
          const fresh = await getHouseholdBalance(householdId, tx);
          balanceByHouseholdId.set(householdId, fresh);
          return fresh;
        }

        const ids: string[] = [];
        for (const row of rows) {
          const refundAmountCents = refundByLessonId.get(row.id) ?? null;
          const newBalanceCents =
            refundAmountCents !== null && row.householdId !== null
              ? await balanceFor(row.householdId)
              : null;
          ids.push(
            await enqueueLessonEmail(tx, {
              lessonId: row.id,
              event: "request_expired",
              actorRole: "system",
              refundAmountCents,
              newBalanceCents,
            }),
          );
        }
        return { expired: rows, outboxIds: ids };
      },
    );
    // Reconcile Google Calendar for each expired lesson. Pending lessons
    // normally have no event in Google so the service short-circuits; the
    // hook catches the edge case where a lesson got synced then rolled
    // back to pending and now expires.
    for (const row of expiredRows) {
      queueMicrotask(() => { void syncLessonToGoogle(row.id); });
    }
    for (const outboxId of expiredOutboxIds) {
      queueMicrotask(() => { void sendLessonEmailOutboxRow(outboxId); });
    }

    const filters = [];
    if (query.status !== undefined) {
      filters.push(eq(lessons.status, query.status));
    }
    if (query.householdId !== undefined) {
      filters.push(eq(lessons.householdId, query.householdId));
    }
    if (query.date !== undefined) {
      // Filter lessons whose starts_at falls on the given LA calendar date.
      // We compare via date_trunc in the LA timezone.
      filters.push(
        sql`date_trunc('day', ${lessons.startsAt} AT TIME ZONE 'America/Los_Angeles') = ${query.date}::date`,
      );
    }
    if (query.calendarSyncStatus !== undefined) {
      filters.push(eq(lessons.calendarSyncStatus, query.calendarSyncStatus));
    }

    // Coach-facing lesson list. Anonymized rows (ADR 034) come through
    // with null identity columns and are mapped to "Deleted family" below.
    const lessonRows = await db
      .select({
        id: lessons.id,
        householdId: lessons.householdId,
        locationId: lessons.locationId,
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
        anonymizedAt: lessons.anonymizedAt,
        locationSnapshot: lessons.locationSnapshot,
        swimmerCount: lessons.swimmerCount,
      })
      .from(lessons)
      .leftJoin(bookingBatches, eq(lessons.batchId, bookingBatches.id))
      .where(filters.length > 0 ? and(...filters) : undefined)
      .orderBy(asc(lessons.startsAt));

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

    const body: LessonResponse[] = lessonRows.map((row) => {
      const anonymized = row.anonymizedAt != null;
      return {
        id: row.id,
        householdId: row.householdId,
        locationId: row.locationId,
        startsAt: row.startsAt.toISOString(),
        durationMinutes: row.durationMinutes as 30 | 45 | 60,
        type: row.type,
        status: row.status,
        swimmers: anonymized ? [] : swimmersByLesson.get(row.id) ?? [],
        expiresAt: row.expiresAt?.toISOString() ?? null,
        approvedAt: row.approvedAt?.toISOString() ?? null,
        declinedAt: row.declinedAt?.toISOString() ?? null,
        declineReason: anonymized ? null : row.declineReason ?? null,
        movedAt: row.movedAt?.toISOString() ?? null,
        previousStartsAt: row.previousStartsAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        batchId: row.batchId,
        batchMode:
          row.batchMode === "manual" || row.batchMode === "weekly" ? row.batchMode : null,
        anonymizedAt: row.anonymizedAt?.toISOString() ?? null,
        locationSnapshot: row.locationSnapshot ?? null,
        swimmerCount: row.swimmerCount ?? null,
      };
    });

    res.json(body);
  }),
);

// ── PATCH /coach/lessons/:id/approve ─────────────────────────────────────────

const LessonIdParamsSchema = z.object({ id: z.string().uuid() });

coachLessonsRouter.patch(
  "/lessons/:id/approve",
  validate({ params: LessonIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const now = new Date();

    const seenRows = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
    const seenLesson = seenRows[0];
    if (!seenLesson) {
      res.status(404).json({ error: "Lesson not found" });
      return;
    }
    if (seenLesson.status !== "pending") {
      res.status(422).json({ error: "Lesson is not pending" });
      return;
    }

    const approveResult = await db.transaction(async (tx) => {
      if (!(await lockUnchangedLesson(tx, seenLesson))) return null;
      const rows = await tx
        .update(lessons)
        .set({ status: "approved", approvedAt: now, approvedBy: req.profile.id })
        .where(and(eq(lessons.id, id), eq(lessons.status, "pending")))
        .returning();
      const rawRow = rows[0];
      if (!rawRow) return null;
      // ADR 034: this UPDATE targets a live pending lesson; narrow the
      // schema-level null widening on identity columns.
      const row = requireLiveLessonFields(rawRow);

      // Parent booking email outbox (ADR 028): CONFIRMED with METHOD:REQUEST
      // .ics. Snapshot-then-increments lessons.calendar_sequence. The parent
      // created the lesson originally; the coach is only approving it here,
      // so initiatedBy stays 'parent'.
      const outboxId = await enqueueLessonEmail(tx, {
        lessonId: row.id,
        event: "lesson_confirmed",
        actorRole: "coach",
        initiatedBy: "parent",
      });

      return { row, outboxId };
    });

    const updated = approveResult?.row;
    const approveOutboxId = approveResult?.outboxId;
    if (!updated) {
      res.status(409).json({ error: LESSON_CHANGED });
      return;
    }

    notifyLessonApproved(updated.id);

    // Fetch swimmers for response.
    const swimmerRows = await db
      .select({ swimmerId: lessonSwimmers.swimmerId, firstName: swimmers.firstName, lastName: swimmers.lastName })
      .from(lessonSwimmers)
      .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
      .where(eq(lessonSwimmers.lessonId, updated.id));

    const body: LessonResponse = {
      id: updated.id,
      householdId: updated.householdId,
      locationId: updated.locationId,
      startsAt: updated.startsAt.toISOString(),
      durationMinutes: updated.durationMinutes as 30 | 45 | 60,
      type: updated.type,
      status: updated.status,
      swimmers: swimmerRows.map((row) => ({
        swimmerId: row.swimmerId,
        firstName: row.firstName,
        lastName: row.lastName,
      })),
      expiresAt: updated.expiresAt?.toISOString() ?? null,
      approvedAt: updated.approvedAt?.toISOString() ?? null,
      declinedAt: null,
      declineReason: null,
      movedAt: updated.movedAt?.toISOString() ?? null,
      previousStartsAt: updated.previousStartsAt?.toISOString() ?? null,
      createdAt: updated.createdAt.toISOString(),
    };

    res.json(body);
    // Reconcile Google Calendar in the background after the response. The
    // service catches its own errors; any rejection here is swallowed by
    // the microtask queue and never affects the booking.
    queueMicrotask(() => { void syncLessonToGoogle(updated.id); });
    if (approveOutboxId) {
      queueMicrotask(() => { void sendLessonEmailOutboxRow(approveOutboxId); });
    }
  }),
);

// ── PATCH /coach/lessons/batch/:batchId/approve-pending ──────────────────────
// Flip every pending lesson in a batch to approved in one transaction, snapshot
// then bump each lesson's calendar_sequence, write one audit row and one
// batch_approved outbox row covering only the newly approved lessons. 409
// no_pending_lessons when nothing is pending. See ADR 030.

const BatchIdParamsSchema = z.object({ batchId: z.string().uuid() });

coachLessonsRouter.patch(
  "/lessons/batch/:batchId/approve-pending",
  validate({ params: BatchIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { batchId } = req.params as { batchId: string };
    const coachProfileId = req.profile.id;

    // Resolve the batch row + its household (used to fetch recipients,
    // location, and swimmer names for the outbox payload).
    const batchRows = await db
      .select()
      .from(bookingBatches)
      .where(eq(bookingBatches.id, batchId))
      .limit(1);
    const batch = batchRows[0];
    if (!batch) {
      res.status(404).json({ error: "Batch not found" });
      return;
    }

    const result = await db.transaction(async (tx) => {
      // Lock every pending lesson in the batch so a concurrent per-lesson
      // approve/decline cannot flip rows underneath us.
      const pendingBefore = (
        await lockLessons(tx, and(eq(lessons.batchId, batchId), eq(lessons.status, "pending")))
      )
        // Live pending lessons: narrow per ADR 034.
        .map(requireLiveLessonFields)
        .sort((first, second) => first.startsAt.getTime() - second.startsAt.getTime());

      if (pendingBefore.length === 0) return { kind: "none" as const };

      const now = getNowUtc();
      const pendingIds = pendingBefore.map((row) => row.id);

      // Snapshot pre-bump calendar_sequence per lesson.
      const sequenceByLesson = new Map<string, number>();
      for (const lesson of pendingBefore) {
        sequenceByLesson.set(lesson.id, lesson.calendarSequence);
      }

      await tx
        .update(lessons)
        .set({
          status: "approved",
          approvedAt: now,
          approvedBy: coachProfileId,
          expiresAt: null,
          calendarSequence: sql`${lessons.calendarSequence} + 1` as unknown as number,
          calendarInviteSentAt: now,
        })
        .where(inArray(lessons.id, pendingIds));

      // Approved rows after the bump — same column set the per-lesson route
      // returns. We don't re-SELECT because we have everything we need.
      const approvedLessons = pendingBefore.map((lesson) => ({
        ...lesson,
        status: "approved" as const,
        approvedAt: now,
        approvedBy: coachProfileId,
        expiresAt: null,
        calendarSequence: lesson.calendarSequence + 1,
        calendarInviteSentAt: now,
      }));

      // Load the batch's household context for the outbox payload.
      const recipientRows = await tx
        .select({ profileId: householdMembers.profileId })
        .from(householdMembers)
        .where(
          and(
            eq(householdMembers.householdId, batch.householdId),
            inArray(householdMembers.role, ["owner", "manager"]),
          ),
        );
      const recipientProfileIds = recipientRows.map((row) => row.profileId);

      // Per-lesson swimmer first names (ADR 030 phase 2 — a batch can mix
      // swimmer sets across lessons). The batch-wide `swimmerFirstNames`
      // below is the sorted union across every approved lesson for the
      // email intro + ICS summary.
      const approvedLessonIds = approvedLessons.map((lesson) => lesson.id);
      const perLessonSwimmerRows = await tx
        .select({
          lessonId: lessonSwimmers.lessonId,
          firstName: swimmers.firstName,
        })
        .from(lessonSwimmers)
        .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
        .where(inArray(lessonSwimmers.lessonId, approvedLessonIds))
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
        approvedLessons.map((lesson) => lesson.locationId),
      );

      const payloadLessons: BatchEmailLesson[] = approvedLessons.map((lesson) => ({
        lessonId: lesson.id,
        startsAtUtc: lesson.startsAt.toISOString(),
        durationMinutes: lesson.durationMinutes as 30 | 45 | 60,
        status: "approved" as const,
        location: locationOf(lesson.locationId),
        swimmerFirstNames: firstNamesByLessonId.get(lesson.id) ?? [],
        // The sender's filter compares current calendar_sequence against
        // snapshot + 1 (ADR 028 and 030). We bumped by one above, so the
        // pre-bump value is what the payload holds.
        calendarSequence: sequenceByLesson.get(lesson.id)!,
      }));

      const calendarToken = buildCalendarTokenForLessons(
        approvedLessons.map((lesson) => ({ id: lesson.id, startsAt: lesson.startsAt })),
      );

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
        location: locationOf(approvedLessons[0]!.locationId),
        swimmerFirstNames,
        lessons: payloadLessons,
        calendarToken,
      };

      // Next (batch_id, event='batch_approved') sequence. Starts at 0.
      const seqRows = await tx
        .select({ max: max(lessonEmailOutbox.sequence) })
        .from(lessonEmailOutbox)
        .where(
          and(
            eq(lessonEmailOutbox.batchId, batchId),
            eq(lessonEmailOutbox.event, "batch_approved"),
          ),
        );
      const nextSeq = (seqRows[0]?.max ?? -1) + 1;

      const outboxInsert = await tx
        .insert(lessonEmailOutbox)
        .values({
          batchId,
          lessonId: null,
          event: "batch_approved",
          sequence: nextSeq,
          recipientProfileIds,
          icsMethod: null,
          icsSequence: null,
          payload,
        })
        .returning({ id: lessonEmailOutbox.id });
      const outboxId = outboxInsert[0]!.id;

      await tx.insert(householdAuditLog).values({
        householdId: batch.householdId,
        actorId: coachProfileId,
        action: "lesson_batch_approved",
        payload: {
          batchId,
          approvedLessonIds: approvedLessons.map((lesson) => lesson.id),
        },
      });

      return {
        kind: "approved" as const,
        approvedIds: approvedLessons.map((lesson) => lesson.id),
        outboxId,
      };
    });

    if (result.kind === "none") {
      res.status(409).json({ error: "no_pending_lessons" });
      return;
    }

    for (const lessonId of result.approvedIds) {
      notifyLessonApproved(lessonId);
      queueMicrotask(() => { void syncLessonToGoogle(lessonId); });
    }
    queueMicrotask(() => { void sendLessonEmailOutboxRow(result.outboxId); });

    const body: CoachBatchApproveResponse = {
      batchId,
      approvedLessonIds: result.approvedIds,
      approvedCount: result.approvedIds.length,
    };
    res.json(body);
  }),
);

// ── PATCH /coach/lessons/:id/decline ─────────────────────────────────────────

coachLessonsRouter.patch(
  "/lessons/:id/decline",
  validate({ params: LessonIdParamsSchema, body: DeclineLessonBodySchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as DeclineLessonBody;
    const now = new Date();

    const seenRows = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
    const seenLesson = seenRows[0];
    if (!seenLesson) {
      res.status(404).json({ error: "Lesson not found" });
      return;
    }
    if (seenLesson.status !== "pending") {
      res.status(422).json({ error: "Lesson is not pending" });
      return;
    }

    const declineResult = await db.transaction(async (tx) => {
      if (!(await lockUnchangedLesson(tx, seenLesson))) return null;
      const rows = await tx
        .update(lessons)
        .set({
          status: "declined",
          declinedAt: now,
          declinedBy: req.profile.id,
          ...(body.reason !== undefined && { declineReason: body.reason }),
        })
        .where(and(eq(lessons.id, id), eq(lessons.status, "pending")))
        .returning();
      const rawRow = rows[0];
      if (!rawRow) return null;
      // ADR 034: this UPDATE targets a live pending lesson; narrow the
      // schema-level null widening on identity columns.
      const row = requireLiveLessonFields(rawRow);

      // ADR 036 §4: decline refunds to the balance in the same tx as
      // the status change. Acquire the household balance lock first so
      // a concurrent charge or refund can't race us. refundLessonCharge
      // no-ops on a lesson that never had a charge (free-lesson rows,
      // pre-payments-era rows).
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${"household-balance:" + row.householdId}))`,
      );
      const refund = await refundLessonCharge(tx, {
        householdId: row.householdId,
        lessonId: row.id,
        actorId: req.profile.id,
      });
      const newBalanceCents = refund.refunded
        ? await getHouseholdBalance(row.householdId, tx)
        : null;

      // Parent booking email outbox (ADR 028). Today the state machine only
      // allows decline from pending, so this never emits a CANCEL .ics; the
      // enqueue helper handles the approved→declined future case defensively.
      const outboxId = await enqueueLessonEmail(tx, {
        lessonId: row.id,
        event: "request_declined",
        actorRole: "coach",
        declineReason: body.reason ?? null,
        refundAmountCents: refund.refunded ? refund.amountCents : null,
        newBalanceCents,
      });

      return { row, outboxId };
    });

    const updated = declineResult?.row;
    const declineOutboxId = declineResult?.outboxId;
    if (!updated) {
      res.status(409).json({ error: LESSON_CHANGED });
      return;
    }

    notifyLessonDeclined(updated.id);

    const swimmerRows = await db
      .select({ swimmerId: lessonSwimmers.swimmerId, firstName: swimmers.firstName, lastName: swimmers.lastName })
      .from(lessonSwimmers)
      .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
      .where(eq(lessonSwimmers.lessonId, updated.id));

    const responseBody: LessonResponse = {
      id: updated.id,
      householdId: updated.householdId,
      locationId: updated.locationId,
      startsAt: updated.startsAt.toISOString(),
      durationMinutes: updated.durationMinutes as 30 | 45 | 60,
      type: updated.type,
      status: updated.status,
      swimmers: swimmerRows.map((row) => ({
        swimmerId: row.swimmerId,
        firstName: row.firstName,
        lastName: row.lastName,
      })),
      expiresAt: updated.expiresAt?.toISOString() ?? null,
      approvedAt: updated.approvedAt?.toISOString() ?? null,
      declinedAt: updated.declinedAt?.toISOString() ?? null,
      declineReason: updated.declineReason ?? null,
      movedAt: updated.movedAt?.toISOString() ?? null,
      previousStartsAt: updated.previousStartsAt?.toISOString() ?? null,
      createdAt: updated.createdAt.toISOString(),
    };

    res.json(responseBody);
    // Reconcile Google Calendar in the background. For a decline the lesson
    // is pending and has no event id, so this is a safe no-op in practice;
    // the hook stays here so the state machine can grow approved→declined
    // later without a code change.
    queueMicrotask(() => { void syncLessonToGoogle(updated.id); });
    if (declineOutboxId) {
      queueMicrotask(() => { void sendLessonEmailOutboxRow(declineOutboxId); });
    }
  }),
);

// ── PATCH /coach/lessons/:id/no-show ─────────────────────────────────────────
//
// Coach-only mark. Allowed on approved or completed lessons whose start time
// has already passed. The cron auto-complete at /internal/cron/tick only
// targets rows where status='approved', so once a lesson is no_show it is
// never auto-promoted back to completed. Keeps the lesson's Google Calendar
// event (ADR 027: no_show now mirrors completed on the shouldExist side).
// No parent email: parents see the status change in-app ("Missed"). The
// ADR 036 §4 refund still writes a `refund_to_balance` ledger row in the
// same tx, which surfaces in /me/balance/history as a "Refund" entry —
// that is how the parent sees the money come back without a new email.

coachLessonsRouter.patch(
  "/lessons/:id/no-show",
  validate({ params: LessonIdParamsSchema, body: MarkNoShowBodySchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const now = new Date();
    const coachProfileId = req.profile.id;

    const seenRows = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
    const seenLesson = seenRows[0];
    if (!seenLesson) {
      res.status(404).json({ error: "Lesson not found" });
      return;
    }

    const outcome = await db.transaction(async (tx) => {
      const lessonRow = await lockUnchangedLesson(tx, seenLesson);
      if (!lessonRow) return { kind: "changed" as const };

      // ADR 034: anonymized rows (past lessons whose household was deleted)
      // keep their terminal status and can satisfy the wrong-status checks
      // below if the row happens to be status=completed. Short-circuit here
      // with a clear 409 so the audit-row and narrow-identity steps never
      // run on a row with null identity columns.
      if (lessonRow.anonymizedAt != null) {
        return { kind: "anonymized" as const };
      }

      if (lessonRow.status === "no_show") {
        return { kind: "already" as const };
      }
      if (lessonRow.status !== "approved" && lessonRow.status !== "completed") {
        return { kind: "wrong_status" as const };
      }
      if (lessonRow.startsAt.getTime() >= now.getTime()) {
        return { kind: "not_started" as const };
      }

      const [rawUpdated] = await tx
        .update(lessons)
        .set({
          status: "no_show",
          noShowAt: now,
          noShowBy: coachProfileId,
        })
        .where(eq(lessons.id, id))
        .returning();
      if (!rawUpdated) throw new Error("no-show update returned no row");
      // This UPDATE targets a live lesson; narrow identity columns.
      const updated = requireLiveLessonFields(rawUpdated);

      // ADR 036 §4: no-show refunds the balance (Jason's rule — see
      // the plan §4 "cancellations, declines, bulk-cancels, no-shows,
      // and expired-pending all refund in full"). Acquire the household
      // balance lock after the row-level `FOR UPDATE` taken above —
      // the row lock orders no-show-vs-no-show-undo on the same lesson;
      // the balance lock orders no-show-vs-charges on the household.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${"household-balance:" + updated.householdId}))`,
      );
      await refundLessonCharge(tx, {
        householdId: updated.householdId,
        lessonId: updated.id,
        actorId: coachProfileId,
      });

      await tx.insert(householdAuditLog).values({
        householdId: updated.householdId,
        actorId: coachProfileId,
        action: "lesson_marked_no_show",
        payload: {
          lessonId: updated.id,
          previousStatus: lessonRow.status,
        },
      });

      return { kind: "ok" as const, lesson: updated };
    });

    if (outcome.kind === "changed") {
      res.status(409).json({ error: LESSON_CHANGED });
      return;
    }
    if (outcome.kind === "anonymized") {
      res.status(409).json({ error: "lesson_anonymized" });
      return;
    }
    if (outcome.kind === "already") {
      res.status(409).json({ error: "already_no_show" });
      return;
    }
    if (outcome.kind === "wrong_status") {
      res.status(422).json({ error: "lesson_not_markable" });
      return;
    }
    if (outcome.kind === "not_started") {
      res.status(422).json({ error: "lesson_not_started" });
      return;
    }

    const swimmerRows = await db
      .select({ swimmerId: lessonSwimmers.swimmerId, firstName: swimmers.firstName, lastName: swimmers.lastName })
      .from(lessonSwimmers)
      .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
      .where(eq(lessonSwimmers.lessonId, outcome.lesson.id));

    const updated = outcome.lesson;
    const responseBody: LessonResponse = {
      id: updated.id,
      householdId: updated.householdId,
      locationId: updated.locationId,
      startsAt: updated.startsAt.toISOString(),
      durationMinutes: updated.durationMinutes as 30 | 45 | 60,
      type: updated.type,
      status: updated.status,
      swimmers: swimmerRows.map((row) => ({
        swimmerId: row.swimmerId,
        firstName: row.firstName,
        lastName: row.lastName,
      })),
      expiresAt: updated.expiresAt?.toISOString() ?? null,
      approvedAt: updated.approvedAt?.toISOString() ?? null,
      declinedAt: updated.declinedAt?.toISOString() ?? null,
      declineReason: updated.declineReason ?? null,
      movedAt: updated.movedAt?.toISOString() ?? null,
      previousStartsAt: updated.previousStartsAt?.toISOString() ?? null,
      createdAt: updated.createdAt.toISOString(),
    };

    res.json(responseBody);
    queueMicrotask(() => { void syncLessonToGoogle(updated.id); });
  }),
);

// ── PATCH /coach/lessons/:id/no-show/undo ────────────────────────────────────
//
// Reverts a no_show mark. Target status is `completed` when the lesson's end
// time has passed (the cron would have promoted it to completed if the
// lesson had stayed approved past end time), otherwise `approved` (lets the
// cron re-promote on its next tick, matching the normal approved→completed
// pathway). Clears no_show_at and no_show_by; preserves completedAt if the
// cron had already set it before the mark.

coachLessonsRouter.patch(
  "/lessons/:id/no-show/undo",
  validate({ params: LessonIdParamsSchema, body: UndoNoShowBodySchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as { chargeType: "balance" | "free" };
    const now = new Date();
    const coachProfileId = req.profile.id;

    const seenRows = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
    const seenLesson = seenRows[0];
    if (!seenLesson) {
      res.status(404).json({ error: "Lesson not found" });
      return;
    }

    const outcome = await db.transaction(async (tx) => {
      const lessonRow = await lockUnchangedLesson(tx, seenLesson);
      if (!lessonRow) return { kind: "changed" as const };
      // ADR 034: an anonymized row can satisfy status=no_show (past
      // no-show lessons keep their status at anonymization). Short-circuit
      // with a clear 409 before the UPDATE + audit-row + narrow-identity
      // steps attempt to run against null identity columns.
      if (lessonRow.anonymizedAt != null) {
        return { kind: "anonymized" as const };
      }
      if (lessonRow.status !== "no_show") {
        return { kind: "not_no_show" as const };
      }

      // ADR 036 Phase 4: undoing a no-show re-charges the lesson (the
      // original no-show refunded). If the family's balance can't cover
      // the re-charge, return 409 so the coach can retry with
      // chargeType='free' to land the undo as a comp instead. Lessons
      // that were originally free (no-show refunded nothing) stay free
      // on undo regardless of chargeType.
      const hadRefund = await tx
        .select({ id: householdBalanceLedger.id })
        .from(householdBalanceLedger)
        .where(
          and(
            eq(householdBalanceLedger.lessonId, id),
            eq(householdBalanceLedger.entryType, "refund_to_balance"),
          ),
        )
        .limit(1);
      const wasCharged = hadRefund.length > 0;

      if (wasCharged && body.chargeType === "balance") {
        // Balance lock first (global acquire order: row lock FOR UPDATE
        // already taken above, so balance lock comes next).
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${"household-balance:" + lessonRow.householdId}))`,
        );

        // ADR 043 §4: mirror the magnitude of the matching refund_to_balance
        // row written when the lesson was no-showed, so an undo recharges
        // *exactly* what we refunded. Recomputing at current rates would
        // silently reprice a lesson against a newer rate card. Fallback to
        // priceForLesson only if no refund row is joinable (should not
        // happen — wasCharged requires one — but guards a future refactor).
        const refundMagnitudeRows = await tx.execute<{
          amount_cents: number;
        }>(sql`
          SELECT ABS(amount_cents) AS amount_cents
          FROM household_balance_ledger
          WHERE lesson_id = ${id}
            AND entry_type = 'refund_to_balance'
          ORDER BY created_at DESC
          LIMIT 1
        `);
        const mirroredCents = refundMagnitudeRows[0]?.amount_cents ?? null;
        let recharge: number;
        if (mirroredCents !== null) {
          recharge = mirroredCents;
        } else {
          const swimmerRows = await tx
            .select({ swimmerId: lessonSwimmers.swimmerId })
            .from(lessonSwimmers)
            .where(eq(lessonSwimmers.lessonId, id));
          const swimmerCount = swimmerRows.length as 1 | 2 | 3 | 4;
          recharge = priceForLesson(
            lessonRow.durationMinutes as LessonDurationMinutes,
            swimmerCount,
          );
        }
        const balance = await getHouseholdBalance(lessonRow.householdId!, tx);
        if (balance < recharge) {
          return {
            kind: "insufficient_balance" as const,
            balanceCents: balance,
            priceCents: recharge,
          };
        }
        await applyLedgerEntry(tx, {
          entryType: "lesson_charge",
          householdId: lessonRow.householdId!,
          actorId: coachProfileId,
          lessonId: id,
          amountCents: -recharge,
        });
      }

      const endMs = lessonRow.startsAt.getTime() + lessonRow.durationMinutes * 60_000;
      const nextStatus: "completed" | "approved" =
        endMs < now.getTime() ? "completed" : "approved";
      const nextCompletedAt =
        nextStatus === "completed" ? (lessonRow.completedAt ?? now) : null;

      const [rawUpdated] = await tx
        .update(lessons)
        .set({
          status: nextStatus,
          noShowAt: null,
          noShowBy: null,
          completedAt: nextCompletedAt,
        })
        .where(eq(lessons.id, id))
        .returning();
      if (!rawUpdated) throw new Error("no-show undo returned no row");
      // ADR 034: this UPDATE targets a live lesson; narrow identity columns.
      const updated = requireLiveLessonFields(rawUpdated);

      await tx.insert(householdAuditLog).values({
        householdId: updated.householdId,
        actorId: coachProfileId,
        action: "lesson_no_show_undone",
        payload: {
          lessonId: updated.id,
          newStatus: nextStatus,
          chargeType: wasCharged ? body.chargeType : "free",
        },
      });

      return { kind: "ok" as const, lesson: updated };
    });

    if (outcome.kind === "changed") {
      res.status(409).json({ error: LESSON_CHANGED });
      return;
    }
    if (outcome.kind === "anonymized") {
      res.status(409).json({ error: "lesson_anonymized" });
      return;
    }
    if (outcome.kind === "not_no_show") {
      res.status(422).json({ error: "lesson_not_no_show" });
      return;
    }
    if (outcome.kind === "insufficient_balance") {
      // 409 (not 422): the undo request itself is well-formed; the
      // conflict is state — the family can't cover the re-charge. The
      // coach's follow-up is to re-send with chargeType='free'.
      res.status(409).json({
        error: "insufficient_balance",
        balanceCents: outcome.balanceCents,
        priceCents: outcome.priceCents,
        shortfallCents: outcome.priceCents - outcome.balanceCents,
      });
      return;
    }

    const swimmerRows = await db
      .select({ swimmerId: lessonSwimmers.swimmerId, firstName: swimmers.firstName, lastName: swimmers.lastName })
      .from(lessonSwimmers)
      .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
      .where(eq(lessonSwimmers.lessonId, outcome.lesson.id));

    const updated = outcome.lesson;
    const responseBody: LessonResponse = {
      id: updated.id,
      householdId: updated.householdId,
      locationId: updated.locationId,
      startsAt: updated.startsAt.toISOString(),
      durationMinutes: updated.durationMinutes as 30 | 45 | 60,
      type: updated.type,
      status: updated.status,
      swimmers: swimmerRows.map((row) => ({
        swimmerId: row.swimmerId,
        firstName: row.firstName,
        lastName: row.lastName,
      })),
      expiresAt: updated.expiresAt?.toISOString() ?? null,
      approvedAt: updated.approvedAt?.toISOString() ?? null,
      declinedAt: updated.declinedAt?.toISOString() ?? null,
      declineReason: updated.declineReason ?? null,
      movedAt: updated.movedAt?.toISOString() ?? null,
      previousStartsAt: updated.previousStartsAt?.toISOString() ?? null,
      createdAt: updated.createdAt.toISOString(),
    };

    res.json(responseBody);
    queueMicrotask(() => { void syncLessonToGoogle(updated.id); });
  }),
);

// ── GET /coach/lessons/:id ────────────────────────────────────────────────────

coachLessonsRouter.get(
  "/lessons/:id",
  validate({ params: LessonIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };

    // LEFT JOIN on lesson_locations — anonymized rows have locationId NULL
    // and still need to come through (ADR 034). The lesson row's
    // anonymizedAt is the discriminator.
    const lessonRows = await db
      .select({
        id: lessons.id,
        householdId: lessons.householdId,
        locationId: lessons.locationId,
        locationName: lessonLocations.name,
        locationAddress: lessonLocations.address,
        locationCity: lessonLocations.city,
        locationState: lessonLocations.state,
        locationZip: lessonLocations.zip,
        isHomePool: sql<boolean>`${lessonLocations.householdId} IS NOT NULL`,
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
        requestedBy: lessons.requestedBy,
        createdAt: lessons.createdAt,
        anonymizedAt: lessons.anonymizedAt,
        locationSnapshot: lessons.locationSnapshot,
        swimmerCount: lessons.swimmerCount,
      })
      .from(lessons)
      .leftJoin(lessonLocations, eq(lessons.locationId, lessonLocations.id))
      .where(eq(lessons.id, id))
      .limit(1);

    const lessonRow = lessonRows[0];
    if (!lessonRow) {
      res.status(404).json({ error: "Lesson not found" });
      return;
    }

    if (lessonRow.anonymizedAt != null) {
      // Anonymized row: identity columns are null, swimmers are gone with
      // their household. Surface "Deleted family" + the location snapshot.
      // The family/booking panels drop to null — the client hides their
      // cards in that state.
      const anonymizedBody: CoachLessonDetail = {
        id: lessonRow.id,
        householdId: null,
        householdName: "Deleted family",
        locationId: null,
        locationName: lessonRow.locationSnapshot ?? "",
        locationAddress: null,
        locationCity: null,
        locationState: null,
        locationZip: null,
        isHomePool: false,
        startsAt: lessonRow.startsAt.toISOString(),
        durationMinutes: lessonRow.durationMinutes as 30 | 45 | 60,
        type: lessonRow.type,
        status: lessonRow.status,
        swimmers: [],
        expiresAt: lessonRow.expiresAt?.toISOString() ?? null,
        approvedAt: lessonRow.approvedAt?.toISOString() ?? null,
        declinedAt: lessonRow.declinedAt?.toISOString() ?? null,
        declineReason: null,
        movedAt: lessonRow.movedAt?.toISOString() ?? null,
        previousStartsAt: lessonRow.previousStartsAt?.toISOString() ?? null,
        createdAt: lessonRow.createdAt.toISOString(),
        anonymizedAt: lessonRow.anonymizedAt.toISOString(),
        locationSnapshot: lessonRow.locationSnapshot,
        swimmerCount: lessonRow.swimmerCount,
        // Anonymized rows have no live household balance to refund to;
        // the coach-side confirmations never render a refund line here.
        chargeAmountCents: null,
        family: null,
        booking: null,
      };
      res.json(anonymizedBody);
      return;
    }

    // Live row — narrow identity columns and proceed with the existing
    // detail assembly.
    const liveLesson = requireLiveLessonFields(lessonRow);

    // The booked-by display name comes from this profile (scrubbed → null).
    // Taken from the base lesson row above, so the detail assembly stays
    // one fan-out instead of two.
    const requestedById = lessonRow.requestedBy;

    const [rawSwimmerRows, chargeAmountCents] = await Promise.all([
      db
        .select({
          swimmerId: lessonSwimmers.swimmerId,
          firstName: swimmers.firstName,
          lastName: swimmers.lastName,
          // Age in LA today — mirrors the coach swimmer-list convention so
          // the detail page never receives the raw birth_date.
          age: sql<number>`EXTRACT(YEAR FROM AGE((now() AT TIME ZONE 'America/Los_Angeles')::date, ${swimmers.birthDate}))::int`,
          clubName: clubs.name,
          otherClubName: swimmerClubs.otherClubName,
        })
        .from(lessonSwimmers)
        .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
        .leftJoin(swimmerClubs, eq(swimmers.id, swimmerClubs.swimmerId))
        .leftJoin(clubs, eq(swimmerClubs.clubId, clubs.id))
        .where(eq(lessonSwimmers.lessonId, id)),
      // ADR 036 Phase 8 Part B Stop 3 piece 4: cancel/decline/no-show
      // confirmations read the outstanding charge from the coach lesson
      // detail. Scoped to the lesson's household so a mistargeted call
      // can't surface another household's charge. Null = free lesson or
      // already-refunded.
      getLessonOutstandingChargeCents(id, liveLesson.householdId),
    ]);

    // Deduplicate swimmers and lock order so the UI renders them the
    // same way the schedule row does (first-added first). `age` tags
    // along because the detail-swimmer payload surfaces it alongside
    // the base CoachLessonSwimmer fields.
    const seenSwimmerIds = new Set<string>();
    const baseSwimmers: (CoachLessonSwimmer & { age: number })[] = [];
    for (const row of rawSwimmerRows) {
      if (seenSwimmerIds.has(row.swimmerId)) continue;
      seenSwimmerIds.add(row.swimmerId);
      baseSwimmers.push({
        swimmerId: row.swimmerId,
        firstName: row.firstName,
        lastName: row.lastName,
        age: Number(row.age),
        clubName: row.clubName ?? row.otherClubName ?? null,
      });
    }
    const swimmerIds = baseSwimmers.map((swimmer) => swimmer.swimmerId);

    // Fan out all per-swimmer, family, and booking lookups in parallel.
    // Each loader is independently scoped to the lesson's household or
    // the lesson's own swimmers — no join reaches outside the lesson's
    // family, so Jason can't see another family's balance or history.
    const [
      lastLessonMap,
      lastEvalMap,
      totalsMap,
      lastFocusRows,
      balanceCents,
      ownerRows,
      bookedByRow,
    ] = await Promise.all([
      fetchLessonDetailLastLessons(swimmerIds, liveLesson.startsAt),
      fetchLessonDetailLastEvals(swimmerIds),
      fetchLessonDetailLessonTotals(swimmerIds),
      fetchLatestFocus(swimmerIds),
      getHouseholdBalance(liveLesson.householdId),
      // Picks the household's owner (role='owner') with the oldest
      // joined_at — matches the parent's "primary contact" convention
      // used on the household settings page. Filters scrubbed profiles
      // so a deleted owner never surfaces null fields; the fallback
      // picker below walks the owner → manager → viewer tiers to pick
      // a display name when no owner remains.
      db
        .select({
          fullName: profiles.fullName,
          phone: profiles.phone,
          email: profiles.email,
        })
        .from(householdMembers)
        .innerJoin(profiles, eq(householdMembers.profileId, profiles.id))
        .where(
          and(
            eq(householdMembers.householdId, liveLesson.householdId),
            eq(householdMembers.role, "owner"),
            sql`${profiles.disabledAt} IS NULL`,
          ),
        )
        .orderBy(asc(householdMembers.joinedAt))
        .limit(1),
      // Booked-by display name — reads from the requester's profile.
      // Scrubbed profiles (ADR 034) return a null fullName; the client
      // renders "—" in that case.
      requestedById !== null
        ? db
            .select({ fullName: profiles.fullName })
            .from(profiles)
            .where(eq(profiles.id, requestedById))
            .limit(1)
        : Promise.resolve([] as { fullName: string | null }[]),
    ]);

    const focusBySwimmer = new Map(
      lastFocusRows.map((row) => [row.swimmerId, row] as const),
    );

    const detailSwimmers: CoachLessonDetailSwimmer[] = baseSwimmers.map(
      (swimmer) => {
        const focus = focusBySwimmer.get(swimmer.swimmerId);
        return {
          ...swimmer,
          lastLesson: lastLessonMap.get(swimmer.swimmerId) ?? null,
          lastEval: lastEvalMap.get(swimmer.swimmerId) ?? null,
          totalCount: totalsMap.get(swimmer.swimmerId)?.totalCount ?? 0,
          firstLessonAt: totalsMap.get(swimmer.swimmerId)?.firstLessonAt ?? null,
          lastFocus: focus
            ? {
                coachingPriority: focus.coachingPriority,
                sessionDate: focus.sessionDate,
              }
            : null,
        };
      },
    );

    // Owner data for the Family card. When no owner exists (every
    // owner profile was scrubbed), fall back to the same owner →
    // manager → viewer picker used today for householdName so the
    // page still shows the family name without surfacing nulls.
    const ownerRow = ownerRows[0] ?? null;

    const memberRows = await db
      .select({ fullName: profiles.fullName })
      .from(householdMembers)
      .innerJoin(profiles, eq(householdMembers.profileId, profiles.id))
      .where(
        and(
          eq(householdMembers.householdId, liveLesson.householdId),
          sql`${profiles.disabledAt} IS NULL`,
        ),
      )
      .orderBy(
        sql`CASE ${householdMembers.role} WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END`,
        asc(householdMembers.joinedAt),
      )
      .limit(1);

    const householdName = memberRows[0]?.fullName ?? null;

    const family: CoachLessonDetailFamily | null = householdName === null
      ? null
      : {
          householdId: liveLesson.householdId,
          householdName,
          ownerFullName: ownerRow?.fullName ?? null,
          ownerEmail: ownerRow?.email ?? null,
          ownerPhone: ownerRow?.phone ?? null,
          balanceCents,
          approximatePrivateHours: approximatePrivateHours(balanceCents),
        };

    const booking: CoachLessonDetailBooking = {
      bookedByName: bookedByRow[0]?.fullName ?? null,
      bookedOnDate: toLADate(liveLesson.createdAt),
      chargedCents: chargeAmountCents,
    };

    const body: CoachLessonDetail = {
      id: liveLesson.id,
      householdId: liveLesson.householdId,
      householdName,
      locationId: liveLesson.locationId,
      locationName: liveLesson.locationName ?? "",
      locationAddress: liveLesson.locationAddress,
      locationCity: liveLesson.locationCity,
      locationState: liveLesson.locationState,
      locationZip: liveLesson.locationZip,
      isHomePool: liveLesson.isHomePool,
      startsAt: liveLesson.startsAt.toISOString(),
      durationMinutes: liveLesson.durationMinutes as 30 | 45 | 60,
      type: liveLesson.type,
      status: liveLesson.status,
      swimmers: detailSwimmers,
      expiresAt: liveLesson.expiresAt?.toISOString() ?? null,
      approvedAt: liveLesson.approvedAt?.toISOString() ?? null,
      declinedAt: liveLesson.declinedAt?.toISOString() ?? null,
      declineReason: liveLesson.declineReason ?? null,
      movedAt: liveLesson.movedAt?.toISOString() ?? null,
      previousStartsAt: liveLesson.previousStartsAt?.toISOString() ?? null,
      createdAt: liveLesson.createdAt.toISOString(),
      anonymizedAt: null,
      locationSnapshot: null,
      swimmerCount: null,
      chargeAmountCents,
      family,
      booking,
    };

    res.json(body);
  }),
);

// LA calendar date (YYYY-MM-DD) for any Date. Used for "booked on" + the
// per-swimmer eval / first-lesson fields — the client needs the LA
// calendar day to match Jason's own clock, not UTC.
function toLADate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

// Per-swimmer most recent approved/completed lesson that happened strictly
// BEFORE the lesson being viewed — "last lesson before this one". Powers
// the Swimmer card's LAST LESSON cell. Returns the pool name used for that
// lesson so the detail shows "Wed, Dec 23 · Swallows Park".
async function fetchLessonDetailLastLessons(
  swimmerIds: string[],
  beforeStartsAt: Date,
): Promise<
  Map<string, { startsAt: string; poolName: string | null }>
> {
  const out = new Map<string, { startsAt: string; poolName: string | null }>();
  if (swimmerIds.length === 0) return out;
  const rows = await db.execute<{
    swimmer_id: string;
    starts_at: Date;
    pool_name: string | null;
  }>(sql`
    SELECT DISTINCT ON (${lessonSwimmers.swimmerId})
      ${lessonSwimmers.swimmerId} AS swimmer_id,
      ${lessons.startsAt} AS starts_at,
      ${lessonLocations.name} AS pool_name
    FROM ${lessonSwimmers}
    INNER JOIN ${lessons} ON ${lessons.id} = ${lessonSwimmers.lessonId}
    LEFT JOIN ${lessonLocations} ON ${lessonLocations.id} = ${lessons.locationId}
    WHERE ${lessonSwimmers.swimmerId} IN (${sql.join(
      swimmerIds.map((swimmerIdValue) => sql`${swimmerIdValue}::uuid`),
      sql`, `,
    )})
      AND ${lessons.startsAt} < ${beforeStartsAt.toISOString()}::timestamptz
      AND ${lessons.status} IN ('approved', 'completed')
    ORDER BY ${lessonSwimmers.swimmerId}, ${lessons.startsAt} DESC
  `);
  for (const row of rows) {
    const startsAt = row.starts_at instanceof Date
      ? row.starts_at
      : new Date(row.starts_at);
    out.set(row.swimmer_id, {
      startsAt: startsAt.toISOString(),
      poolName: row.pool_name,
    });
  }
  return out;
}

// Per-swimmer most recent evaluation session. `overallLevel` = rounded
// average of grades across non-void skill_ratings on that session, clamped
// to 1..5. Null `overallLevel` when the session has no graded ratings.
async function fetchLessonDetailLastEvals(
  swimmerIds: string[],
): Promise<
  Map<string, { sessionDate: string; overallLevel: number | null }>
> {
  const out = new Map<
    string,
    { sessionDate: string; overallLevel: number | null }
  >();
  if (swimmerIds.length === 0) return out;
  const rows = await db.execute<{
    swimmer_id: string;
    session_date: string;
    overall_level: string | null;
  }>(sql`
    WITH latest AS (
      SELECT DISTINCT ON (${evaluationSessions.swimmerId})
        ${evaluationSessions.id} AS session_id,
        ${evaluationSessions.swimmerId} AS swimmer_id,
        to_char(${evaluationSessions.sessionDate}, 'YYYY-MM-DD') AS session_date
      FROM ${evaluationSessions}
      WHERE ${evaluationSessions.swimmerId} IN (${sql.join(
        swimmerIds.map((swimmerIdValue) => sql`${swimmerIdValue}::uuid`),
        sql`, `,
      )})
      ORDER BY
        ${evaluationSessions.swimmerId},
        ${evaluationSessions.sessionDate} DESC,
        ${evaluationSessions.createdAt} DESC,
        ${evaluationSessions.id} DESC
    )
    SELECT
      latest.swimmer_id,
      latest.session_date,
      ROUND(AVG(${skillRatings.grade})) AS overall_level
    FROM latest
    LEFT JOIN ${skillRatings}
      ON ${skillRatings.sessionId} = latest.session_id
     AND ${skillRatings.grade} IS NOT NULL
     AND ${skillRatings.voidedAt} IS NULL
    GROUP BY latest.swimmer_id, latest.session_date
  `);
  for (const row of rows) {
    const raw = row.overall_level === null ? null : Number(row.overall_level);
    const overallLevel =
      raw === null || Number.isNaN(raw)
        ? null
        : Math.min(5, Math.max(1, Math.round(raw)));
    out.set(row.swimmer_id, {
      sessionDate: row.session_date,
      overallLevel,
    });
  }
  return out;
}

// Per-swimmer lifetime totals: count of approved/completed lessons and
// the LA calendar date of the earliest such lesson. "Lifetime" here is
// not scoped to a household — Jason's view of a swimmer spans every
// family they've been part of, matching the Swimmer page's totals.
async function fetchLessonDetailLessonTotals(
  swimmerIds: string[],
): Promise<Map<string, { totalCount: number; firstLessonAt: string | null }>> {
  const out = new Map<
    string,
    { totalCount: number; firstLessonAt: string | null }
  >();
  if (swimmerIds.length === 0) return out;
  const rows = await db.execute<{
    swimmer_id: string;
    total_count: string;
    first_lesson_at: string | null;
  }>(sql`
    SELECT
      ${lessonSwimmers.swimmerId} AS swimmer_id,
      COUNT(*)::text AS total_count,
      to_char(
        MIN(${lessons.startsAt}) AT TIME ZONE 'America/Los_Angeles',
        'YYYY-MM-DD'
      ) AS first_lesson_at
    FROM ${lessonSwimmers}
    INNER JOIN ${lessons} ON ${lessons.id} = ${lessonSwimmers.lessonId}
    WHERE ${lessonSwimmers.swimmerId} IN (${sql.join(
      swimmerIds.map((swimmerIdValue) => sql`${swimmerIdValue}::uuid`),
      sql`, `,
    )})
      AND ${lessons.status} IN ('approved', 'completed')
    GROUP BY ${lessonSwimmers.swimmerId}
  `);
  for (const row of rows) {
    out.set(row.swimmer_id, {
      totalCount: Number(row.total_count),
      firstLessonAt: row.first_lesson_at,
    });
  }
  return out;
}

// ── GET /coach/lessons/:id/notes ──────────────────────────────────────────────

coachLessonsRouter.get(
  "/lessons/:id/notes",
  validate({ params: LessonIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };

    const lessonRows = await db
      .select({ id: lessons.id })
      .from(lessons)
      .where(eq(lessons.id, id))
      .limit(1);

    if (!lessonRows[0]) {
      res.status(404).json({ error: "Lesson not found" });
      return;
    }

    const noteRows = await db
      .select({
        id: coachNotes.id,
        swimmerId: coachNotes.swimmerId,
        sessionId: coachNotes.sessionId,
        lessonId: coachNotes.lessonId,
        body: coachNotes.body,
        createdBy: coachNotes.createdBy,
        createdAt: coachNotes.createdAt,
        updatedAt: coachNotes.updatedAt,
      })
      .from(coachNotes)
      .where(eq(coachNotes.lessonId, id))
      .orderBy(desc(coachNotes.createdAt));

    const notes: CoachNoteResponse[] = noteRows.map((note) => ({
      id: note.id,
      swimmerId: note.swimmerId,
      sessionId: note.sessionId,
      lessonId: note.lessonId,
      body: note.body,
      createdBy: note.createdBy,
      createdAt: note.createdAt.toISOString(),
      updatedAt: note.updatedAt.toISOString(),
    }));

    res.json(notes);
  }),
);

// ── POST /coach/lessons ───────────────────────────────────────────────────────
// Coach-booked lessons (ADR 029). Approved immediately, no pending step.
// `approved_by` is the coach's profile id (non-null — distinct from system
// auto-approval where approved_by=null per ADR 021). Writes a household
// audit row + an outbox row + the lesson in one transaction under the same
// advisory day lock as parent booking.

coachLessonsRouter.post(
  "/lessons",
  validate({ body: CoachCreateLessonBodySchema }),
  asyncHandler(async (req, res) => {
    const body = req.body as CoachCreateLessonBody;
    const coachProfileId = req.profile.id;
    const startsAt = new Date(body.startsAt);
    const nowUtc = getNowUtc();

    // ── Hard reject: start in the past ────────────────────────────────────────
    // Not acknowledgeable. Lessons that would already be underway or over
    // cannot be booked, regardless of overrideWindow.
    if (startsAt.getTime() <= nowUtc.getTime()) {
      res.status(422).json({ error: "start_in_past" });
      return;
    }

    // ── Household exists ──────────────────────────────────────────────────────
    const householdRows = await db
      .select({ id: households.id })
      .from(households)
      .where(eq(households.id, body.householdId))
      .limit(1);
    if (!householdRows[0]) {
      res.status(404).json({ error: "Household not found" });
      return;
    }

    // ── Swimmers belong to the household and are active ───────────────────────
    const swimmerRows = await db
      .select({ id: swimmers.id, householdId: swimmers.householdId, archivedAt: swimmers.archivedAt })
      .from(swimmers)
      .where(inArray(swimmers.id, body.swimmerIds));

    // A missing swimmer id (short count) is intentionally reported as
    // "swimmers_not_in_household", the SAME code used for the belongs-to-
    // a-different-household case below. Returning a distinct "not found"
    // code would let a caller probe which swimmer UUIDs exist in the
    // system vs. which belong to someone else's household. The row-level
    // existence of a swimmer id is itself household-private data.
    if (swimmerRows.length !== body.swimmerIds.length) {
      res.status(422).json({ error: "swimmers_not_in_household" });
      return;
    }
    const allInHousehold = swimmerRows.every(
      (row) => row.householdId === body.householdId && row.archivedAt === null,
    );
    if (!allInHousehold) {
      res.status(422).json({ error: "swimmers_not_in_household" });
      return;
    }

    // ── Location exists and is accessible ─────────────────────────────────────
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
    if (location.householdId !== null && location.householdId !== body.householdId) {
      res.status(422).json({ error: "not_this_households_home_pool" });
      return;
    }
    if (isUnapprovedHomePool(location)) {
      res.status(422).json({ error: "home_pool_not_approved" });
      return;
    }

    // ── Derive LA calendar date (for the lock key and the hours check) ───────
    const laDateParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(startsAt);
    const getPart = (type: string) => laDateParts.find((p) => p.type === type)?.value ?? "";
    const laDateStr = `${getPart("year")}-${getPart("month")}-${getPart("day")}`;

    // ── Fetch availability data for warning computation ───────────────────────
    const [configRows, seasonRows, overrideRows, blockedRows, bufferRows, existingLessonRows, closureRows, yearlyClosureRows] =
      await Promise.all([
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
          // Live pending/approved lessons always have locationId populated —
          // narrow per ADR 034.
          .then((rows) => rows.map(requireLiveLocationId)),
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

    // Pool closures are a hard reject for both parents and the coach — the
    // coach's `overrideWindow` acknowledgement flow covers out-of-hours and
    // travel-buffer warnings, not a pool that is physically closed. Any
    // overlap short-circuits with a 422 before the balance lock + insert.
    const laClosures = selectClosuresForLocation(closureRows, body.locationId);
    const laYearlyClosures = selectYearlyClosuresForLocation(yearlyClosureRows, body.locationId);
    const closedOneOff = laClosures.some((closure) =>
      closureCoversDate({ startDate: closure.startDate, endDate: closure.endDate }, laDateStr),
    );
    const closedYearly = laYearlyClosures.some((rule) => yearlyClosureCoversDate(rule, laDateStr));
    if (closedOneOff || closedYearly) {
      res.status(422).json({ error: "pool_closed" });
      return;
    }

    // ── Server-computed override warnings ─────────────────────────────────────
    // The server is the sole authority on what fired. The client's
    // `acknowledgedWarnings` is a question ("I'm OK with these"), never
    // an answer ("there aren't any").
    const warnings = computeCoachBookingWarnings({
      startsAt,
      durationMinutes: body.durationMinutes,
      locationId: body.locationId,
      laDateStr,
      nowUtc,
      config,
      seasons,
      overrides,
      blocked: blockedRows,
      driveTimes: bufferRows,
      existingLessons: existingLessonRows,
    });

    const anyWarning = (Object.values(warnings) as boolean[]).some((flag) => flag);

    if (anyWarning) {
      if (!body.overrideWindow) {
        const resp: CoachCreateLessonWarningsResponse = {
          error: "warnings_not_acknowledged",
          warnings,
        };
        res.status(409).json(resp);
        return;
      }
      // overrideWindow=true: every TRUE warning must be acknowledged.
      const unacknowledged = (Object.keys(warnings) as (keyof CoachBookingWarnings)[]).some(
        (key) => warnings[key] && !body.acknowledgedWarnings[key],
      );
      if (unacknowledged) {
        const resp: CoachCreateLessonWarningsResponse = {
          error: "warnings_not_acknowledged",
          warnings,
        };
        res.status(409).json(resp);
        return;
      }
    }

    // Authoritative price (ADR 036 + 043). Only used when chargeType='balance';
    // `free` bookings don't touch money. Schema caps swimmerIds at 4 and
    // durationMinutes to {30, 45, 60}, so the casts are safe. The effective
    // swimmer count for pricing is computed inside the tx — always_charge_
    // one_kid_rate collapses it to 1. Coach booking ignores the 4-kid gate
    // (ADR 043 §3): Jason can always book 4-swimmer lessons.
    const swimmerCount = body.swimmerIds.length as SwimmerCount;
    const durationMinutes = body.durationMinutes as LessonDurationMinutes;

    // ── Transact: advisory lock → overlap check → insert ──────────────────────
    const result = await db.transaction(async (tx) => {
      await lockHomePoolsForBooking(tx, body.householdId);
      // Same lock key as POST /lessons so parent + coach writes serialize.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${"lesson-day:" + laDateStr}))`,
      );
      // Per-household balance lock, strictly after the day lock (ADR 036
      // §1). Taken for both chargeType='balance' and ='free' so a free
      // lesson's marker insert and a concurrent charge for the same
      // household still serialize.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${"household-balance:" + body.householdId}))`,
      );

      if (!(await arePoolsStillBookable(tx, [body.locationId], body.householdId))) {
        return { kind: "pool_unavailable" as const };
      }
      if (!(await areSwimmersStillActive(tx, body.swimmerIds, body.householdId))) {
        return { kind: "swimmer_removed" as const };
      }

      // ADR 043: load the household's billing flag (only the one-kid rate
      // override matters here; 4-kid gating is parent-only) and compute
      // the effective count used for pricing.
      const billingRows = await tx
        .select({ alwaysChargeOneKidRate: households.alwaysChargeOneKidRate })
        .from(households)
        .where(eq(households.id, body.householdId))
        .limit(1);
      const effectiveCount: SwimmerCount = billingRows[0]?.alwaysChargeOneKidRate
        ? 1
        : swimmerCount;
      const priceCents = priceForLesson(durationMinutes, effectiveCount);

      // Re-fetch existing lessons inside the lock. Hard reject on any time
      // overlap at any location — Jason cannot be in two places at once.
      // This is independent of the slot engine's travel-buffer/daily-cap
      // behavior (those are warnings, not hard rejects).
      const freshExisting = await tx
        .select({
          startsAt: lessons.startsAt,
          durationMinutes: lessons.durationMinutes,
          locationId: lessons.locationId,
        })
        .from(lessons)
        .where(inArray(lessons.status, ["pending", "approved"]));

      const newStartMs = startsAt.getTime();
      const newEndMs = newStartMs + body.durationMinutes * 60_000;
      const overlaps = freshExisting.some((row) => {
        const existingStartMs = row.startsAt.getTime();
        const existingEndMs = existingStartMs + row.durationMinutes * 60_000;
        return newStartMs < existingEndMs && existingStartMs < newEndMs;
      });
      if (overlaps) return { kind: "slot_unavailable" as const };

      // Balance gate for chargeType='balance'. A coach-triggered
      // insufficient_balance is a UI error the coach needs to hear
      // about distinctly — the UI will offer "switch to free lesson"
      // or "ask the family to top up".
      if (body.chargeType === "balance") {
        const balanceCents = await getHouseholdBalance(body.householdId, tx);
        if (balanceCents < priceCents) {
          return {
            kind: "insufficient_balance" as const,
            balanceCents,
            priceCents,
          };
        }
      }

      const type: "private" | "family" = body.swimmerIds.length === 1 ? "private" : "family";
      const now = new Date();

      const insertedRows = await tx
        .insert(lessons)
        .values({
          householdId: body.householdId,
          locationId: body.locationId,
          startsAt,
          durationMinutes: body.durationMinutes,
          type,
          status: "approved",
          requestedBy: coachProfileId,
          approvedAt: now,
          approvedBy: coachProfileId,
          expiresAt: null,
        })
        .returning();
      // ADR 034: INSERT of a live lesson; narrow identity columns.
      const inserted = requireLiveLessonFields(insertedRows[0]!);

      await tx.insert(lessonSwimmers).values(
        body.swimmerIds.map((swimmerId) => ({ lessonId: inserted.id, swimmerId })),
      );

      // ADR 036 §4: balance → charge the family at the current price.
      // free → write a `free_lesson` marker (amount 0) so the family's
      // history page can explain the lesson's existence; a cancel of a
      // free lesson later refunds nothing (refundLessonCharge no-ops).
      if (body.chargeType === "balance") {
        await applyLedgerEntry(tx, {
          entryType: "lesson_charge",
          householdId: body.householdId,
          actorId: coachProfileId,
          lessonId: inserted.id,
          amountCents: -priceCents,
        });
      } else {
        await applyLedgerEntry(tx, {
          entryType: "free_lesson",
          householdId: body.householdId,
          actorId: coachProfileId,
          lessonId: inserted.id,
        });
      }

      // Audit row — SAME transaction as the lesson insert (CLAUDE.md rule).
      // `override` holds the SERVER-computed warnings for this submission,
      // or null when no warning fired. Never the client's acknowledgement set.
      await tx.insert(householdAuditLog).values({
        householdId: body.householdId,
        actorId: coachProfileId,
        action: "lesson_booked_by_coach",
        payload: {
          lessonId: inserted.id,
          locationId: body.locationId,
          startsAt: startsAt.toISOString(),
          durationMinutes: body.durationMinutes,
          swimmerIds: body.swimmerIds,
          override: anyWarning ? warnings : null,
          chargeType: body.chargeType,
        },
      });

      // Outbox row — same transaction. initiatedBy='coach' tells the
      // LessonConfirmed template to render coach-scheduled copy.
      const outboxId = await enqueueLessonEmail(tx, {
        lessonId: inserted.id,
        event: "lesson_confirmed",
        actorRole: "coach",
        initiatedBy: "coach",
      });

      // Coach alert row (ADR 031). Auto-approved category because the
      // coach booked it themselves. Inside the tx so a rollback also
      // rolls back the notification. The current single-coach stub
      // writes to self; a multi-coach future would route to the booking
      // coach via the lesson's coach_id column.
      const coachNotificationId = await notifyBookingCreated(tx, inserted.id, true);

      return {
        kind: "ok" as const,
        lesson: inserted,
        outboxId,
        coachNotificationId,
      };
    });

    if (result.kind === "pool_unavailable") {
      res.status(422).json({ error: "pool_unavailable" });
      return;
    }
    if (result.kind === "swimmer_removed") {
      res.status(422).json({ error: "swimmers_not_in_household" });
      return;
    }
    if (result.kind === "slot_unavailable") {
      res.status(422).json({ error: "slot_unavailable" });
      return;
    }
    if (result.kind === "insufficient_balance") {
      res.status(422).json({
        error: "insufficient_balance",
        balanceCents: result.balanceCents,
        priceCents: result.priceCents,
        shortfallCents: result.priceCents - result.balanceCents,
      });
      return;
    }
    const { lesson: committed, outboxId, coachNotificationId } = result;

    queueCoachNotificationSend(coachNotificationId);

    // Response: fetch swimmers for the response body.
    const swimmerResponseRows = await db
      .select({ swimmerId: lessonSwimmers.swimmerId, firstName: swimmers.firstName, lastName: swimmers.lastName })
      .from(lessonSwimmers)
      .innerJoin(swimmers, eq(lessonSwimmers.swimmerId, swimmers.id))
      .where(eq(lessonSwimmers.lessonId, committed.id));

    const responseBody: LessonResponse = {
      id: committed.id,
      householdId: committed.householdId,
      locationId: committed.locationId,
      startsAt: committed.startsAt.toISOString(),
      durationMinutes: committed.durationMinutes as 30 | 45 | 60,
      type: committed.type,
      status: committed.status,
      swimmers: swimmerResponseRows.map((row) => ({
        swimmerId: row.swimmerId,
        firstName: row.firstName,
        lastName: row.lastName,
      } as LessonSwimmer)),
      expiresAt: null,
      approvedAt: committed.approvedAt?.toISOString() ?? null,
      declinedAt: null,
      declineReason: null,
      movedAt: null,
      previousStartsAt: null,
      createdAt: committed.createdAt.toISOString(),
    };

    res.status(201).json(responseBody);
    // Fire-and-forget: Google Calendar sync (ADR 027) + outbox sender (ADR 028).
    queueMicrotask(() => { void syncLessonToGoogle(committed.id); });
    queueMicrotask(() => { void sendLessonEmailOutboxRow(outboxId); });
  }),
);

// ── GET /coach/households ─────────────────────────────────────────────────────
// Search households by swimmer name, member name, or household name.
// Case-insensitive contains across four columns via a UNION on household ids.
// Short queries (< 2 chars) return []; this is UX, not an error.

coachLessonsRouter.get(
  "/households",
  validate({ query: CoachHouseholdSearchQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as CoachHouseholdSearchQuery;
    const limit = query.limit ?? 20;

    // Resolve the set of matching household ids. Two paths:
    // - householdId filter → direct lookup, used by /coach/book's pre-fill
    //   from /coach/swimmers/[id]. Bypasses the min-query-length rule.
    // - q filter → contains search across swimmer/member/household name.
    let topIds: string[];
    if (query.householdId !== undefined) {
      topIds = [query.householdId];
    } else {
      const q = (query.q ?? "").trim();
      if (q.length < COACH_HOUSEHOLD_SEARCH_MIN_LENGTH) {
        res.json([] as CoachHouseholdSearchResponse);
        return;
      }
      const pattern = `%${q}%`;

      // Four small ILIKE queries beat one giant UNION ALL for readability at
      // Jason's roster size; the DB plans each as an indexed table scan.
      const [swimmerHits, memberHits, householdHits] = await Promise.all([
        db
          .select({ householdId: swimmers.householdId })
          .from(swimmers)
          .where(
            or(
              sql`${swimmers.firstName} ILIKE ${pattern}`,
              sql`${swimmers.lastName} ILIKE ${pattern}`,
            ),
          ),
        db
          .select({ householdId: householdMembers.householdId })
          .from(householdMembers)
          .innerJoin(profiles, eq(profiles.id, householdMembers.profileId))
          .where(sql`${profiles.fullName} ILIKE ${pattern}`),
        db
          .select({ householdId: households.id })
          .from(households)
          .where(sql`${households.name} ILIKE ${pattern}`),
      ]);

      // ADR 038: swimmers.householdId is nullable now, so unlinked-swimmer
      // name hits would surface a null household id — drop those from the
      // set. Unlinked swimmers never participate in the coach booking
      // household search because they can't be booked.
      const matchingIds = Array.from(
        new Set<string>(
          [
            ...swimmerHits.map((row) => row.householdId),
            ...memberHits.map((row) => row.householdId),
            ...householdHits.map((row) => row.householdId),
          ].filter((id): id is string => id !== null),
        ),
      );
      if (matchingIds.length === 0) {
        res.json([] as CoachHouseholdSearchResponse);
        return;
      }
      topIds = matchingIds.slice(0, limit);
    }

    // Fetch each matched household's name, member full names, swimmers, and
    // its active home-pool location id (if any) in parallel.
    const [householdRows, memberRows, swimmerDetailRows, homePoolRows] = await Promise.all([
      db
        .select({ id: households.id, name: households.name })
        .from(households)
        .where(inArray(households.id, topIds))
        .orderBy(asc(households.name)),
      db
        .select({ householdId: householdMembers.householdId, fullName: profiles.fullName })
        .from(householdMembers)
        .innerJoin(profiles, eq(profiles.id, householdMembers.profileId))
        .where(inArray(householdMembers.householdId, topIds)),
      db
        .select({
          id: swimmers.id,
          householdId: swimmers.householdId,
          firstName: swimmers.firstName,
          lastName: swimmers.lastName,
          archivedAt: swimmers.archivedAt,
        })
        .from(swimmers)
        .where(inArray(swimmers.householdId, topIds))
        .orderBy(asc(swimmers.firstName)),
      db
        .select({ id: lessonLocations.id, householdId: lessonLocations.householdId })
        .from(lessonLocations)
        .where(
          and(
            inArray(lessonLocations.householdId, topIds),
            eq(lessonLocations.isActive, true),
          ),
        ),
    ]);

    const membersByHousehold = new Map<string, string[]>();
    for (const row of memberRows) {
      const list = membersByHousehold.get(row.householdId) ?? [];
      if (row.fullName) list.push(row.fullName);
      membersByHousehold.set(row.householdId, list);
    }

    const swimmersByHousehold = new Map<string, CoachHouseholdSearchSwimmer[]>();
    for (const row of swimmerDetailRows) {
      // ADR 038: swimmers.householdId is nullable. The inArray filter above
      // already excluded nulls via SQL three-valued logic; this guard is
      // for TypeScript's benefit.
      if (row.householdId === null) continue;
      const list = swimmersByHousehold.get(row.householdId) ?? [];
      list.push({
        id: row.id,
        firstName: row.firstName,
        lastName: row.lastName,
        isArchived: row.archivedAt !== null,
      });
      swimmersByHousehold.set(row.householdId, list);
    }

    const homePoolByHousehold = new Map<string, string>();
    for (const row of homePoolRows) {
      if (row.householdId) homePoolByHousehold.set(row.householdId, row.id);
    }

    const results: CoachHouseholdSearchResult[] = householdRows.map((row) => ({
      householdId: row.id,
      householdName: row.name,
      memberFullNames: membersByHousehold.get(row.id) ?? [],
      swimmers: swimmersByHousehold.get(row.id) ?? [],
      homePoolLocationId: homePoolByHousehold.get(row.id) ?? null,
    }));

    res.json(results satisfies CoachHouseholdSearchResponse);
  }),
);

// POST /coach/lessons/:id/auto-move
//
// One-shot auto-move for a single lesson — exposed for the "Move to
// next open pool" button on the Pools page's "Needs attention" list.
// Uses the same engine as the closure / hide paths; price and balance
// stay unchanged, Google Calendar sync and the family email fan out
// post-commit.
const AutoMoveLessonParamsSchema = z.object({ id: z.string().uuid() });

coachLessonsRouter.post(
  "/lessons/:id/auto-move",
  validate({ params: AutoMoveLessonParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id } = req.params as { id: string };
    const coachId = req.profile.id;

    const seenRows = await db.select().from(lessons).where(eq(lessons.id, id)).limit(1);
    const seenLesson = seenRows[0];
    if (!seenLesson) {
      res.status(404).json({ error: "lesson_not_auto_moveable" });
      return;
    }

    const result = await db.transaction(async (tx) => {
      if (!(await lockUnchangedLesson(tx, seenLesson))) return LESSON_CHANGED;
      return autoMoveOneLesson({
        tx,
        lessonId: id,
        actorId: coachId,
        // "pool_hidden" is the catch-all reason for manual invocations
        // — the user clicked "Move to next open pool" on the flagged
        // list. Closure id isn't needed because the trigger wasn't a
        // specific closure row.
        reason: { kind: "pool_hidden" },
      });
    });

    if (result === LESSON_CHANGED) {
      res.status(409).json({ error: LESSON_CHANGED });
      return;
    }
    if (result === null) {
      res.status(404).json({ error: "lesson_not_auto_moveable" });
      return;
    }

    if ("outboxId" in result) {
      // Post-commit fan-out for the one moved lesson.
      queueMicrotask(() => void syncLessonToGoogle(result.lessonId));
      queueMicrotask(() => void sendLessonEmailOutboxRow(result.outboxId));
      res.json({ moved: result });
      return;
    }

    res.json({ needsAttention: result });
  }),
);
