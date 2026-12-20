import type {
  AvailabilityConfig,
  AvailabilityOverride,
  AvailabilitySeason,
  SlotState,
  SlotWithState,
  YearlyClosureRule,
} from "@swim-app/shared";
import { bookingWindowEnd, yearlyClosureCoversDate } from "@swim-app/shared";
import { effectiveHours } from "./effectiveHours";

export interface SlotParams {
  date: string; // YYYY-MM-DD in America/Los_Angeles
  durationMinutes: 30 | 45 | 60;
  locationId: string;
  existingLessons: {
    startsAt: Date;
    durationMinutes: number;
    locationId: string;
  }[];
  // locationId is null for pool-agnostic blocks (applies everywhere) and set
  // for pool-scoped blocks (only applies when the slot query's locationId
  // matches). See ADR 033.
  blockedTimes: { startsAt: Date; endsAt: Date; locationId: string | null }[];
  // Day-range closures at `locationId`. Each closure blocks the entire LA
  // calendar day from `startDate` to `endDate` inclusive. Only entries whose
  // `locationId` matches the slot query's `locationId` should be passed in —
  // the slot engine does not filter by pool here. Omit entirely when no
  // closures apply so existing callers don't need to pass an empty array.
  poolClosures?: { startDate: string; endDate: string }[];
  // Recurring closures at `locationId`, same filter rule as poolClosures.
  // Each rule applies every year — the shared `yearlyClosureCoversDate`
  // helper handles year wrap and leap-year Feb 29. Omit when none apply.
  yearlyClosures?: YearlyClosureRule[];
  // ADR 044: raw rows from pool_drive_times. 'google' rows store Google's
  // Compute Route Matrix duration without the coach's drive-time buffer —
  // it's applied here at read time via config.driveTimeBufferMinutes.
  // 'manual' rows are used as entered (no buffer added). Missing pair →
  // DEFAULT_TRAVEL_BUFFER_MINUTES (30).
  driveTimes: {
    fromLocationId: string;
    toLocationId: string;
    minutes: number;
    source: "google" | "manual";
  }[];
  config: AvailabilityConfig;
  seasons: AvailabilitySeason[];
  overrides: AvailabilityOverride[];
  gcalBusyTimes: { startsAt: Date; endsAt: Date }[]; // empty until PR 6
  nowUtc: Date;
  // When true, the 16-hour notice window (config.bookingMinAdvanceHours) is
  // not applied. Slots before `nowUtc` are still "past" and still filtered.
  // Set by callers who know the request is coach-side (coach reschedule
  // recheck, coach-only `coachBypassNotice=true` slot queries). Parent
  // requests always leave this undefined/false.
  skipMinAdvance?: boolean;
}

export interface Slot {
  startsAt: Date;
  endsAt: Date;
}

type Interval = [number, number]; // [startMs, endMs]
const LA_TZ = "America/Los_Angeles";
const MIN_MS = 60_000;
const FIFTEEN_MS = 15 * MIN_MS;
const DEFAULT_TRAVEL_BUFFER_MINUTES = 30;

// Returns (UTC epoch ms) - (LA epoch ms) for a given instant — i.e. the LA UTC offset.
function getLaOffsetMs(date: Date): number {
  const toEpoch = (tz: string) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hour12: false,
    }).formatToParts(date);
    const get = (type: string) =>
      Number(parts.find((p) => p.type === type)?.value ?? 0);
    return Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour") % 24, // guard: some impls return 24 for midnight
      get("minute"),
      get("second"),
    );
  };
  return toEpoch("UTC") - toEpoch(LA_TZ);
}

// Converts a wall-clock date+time in America/Los_Angeles to a UTC Date.
export function laToUtc(dateStr: string, timeStr: string): Date {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  const hour = Number(timeStr.slice(0, 2));
  const min = Number(timeStr.slice(3, 5));

  // Initial approximation uses PDT (UTC-7); getLaOffsetMs corrects for PST/PDT.
  const approxMs = Date.UTC(year, month - 1, day, hour + 7, min);
  const offsetMs = getLaOffsetMs(new Date(approxMs));
  return new Date(Date.UTC(year, month - 1, day, hour, min) + offsetMs);
}

// Returns the YYYY-MM-DD date for a UTC instant as seen in LA.
export function getDateInLA(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: LA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// Returns ISO day-of-week (1=Mon … 7=Sun) for a YYYY-MM-DD date string.
export function getISODayOfWeek(dateStr: string): number {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const day = Number(dateStr.slice(8, 10));
  // Noon UTC avoids any timezone-day-boundary issue.
  const jsDay = new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

function getTravelBufferMs(
  from: string,
  to: string,
  driveTimes: SlotParams["driveTimes"],
  driveTimeBufferMinutes: number,
): number {
  if (from === to) return 0;
  const row = driveTimes.find(
    (entry) => entry.fromLocationId === from && entry.toLocationId === to,
  );
  if (row === undefined) return DEFAULT_TRAVEL_BUFFER_MINUTES * MIN_MS;
  // 'google' rows store Google's raw minutes — add the coach's buffer here.
  // 'manual' rows are used as entered.
  const minutes = row.source === "google" ? row.minutes + driveTimeBufferMinutes : row.minutes;
  return minutes * MIN_MS;
}

function mergeIntervals(intervals: Interval[]): Interval[] {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const first = sorted[0]!;
  const merged: Interval[] = [[first[0], first[1]]];
  for (let index = 1; index < sorted.length; index++) {
    const current = sorted[index]!;
    const last = merged[merged.length - 1]!;
    if (current[0] <= last[1]) {
      last[1] = Math.max(last[1], current[1]);
    } else {
      merged.push([current[0], current[1]]);
    }
  }
  return merged;
}

function subtractIntervals(window: Interval, forbidden: Interval[]): Interval[] {
  let remaining: Interval[] = [[window[0], window[1]]];
  for (const [fStart, fEnd] of forbidden) {
    const next: Interval[] = [];
    for (const [rStart, rEnd] of remaining) {
      if (fEnd <= rStart || fStart >= rEnd) {
        next.push([rStart, rEnd]);
      } else {
        if (fStart > rStart) next.push([rStart, fStart]);
        if (fEnd < rEnd) next.push([fEnd, rEnd]);
      }
    }
    remaining = next;
  }
  return remaining;
}

// Merge overlapping or adjacent slot windows into a minimal list.
export function mergeSlotWindows(slots: Slot[]): Slot[] {
  if (slots.length === 0) return [];
  const sorted = [...slots].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  const first = sorted[0]!;
  const merged: Slot[] = [{ startsAt: first.startsAt, endsAt: first.endsAt }];
  for (let index = 1; index < sorted.length; index++) {
    const current = sorted[index]!;
    const last = merged[merged.length - 1]!;
    if (current.startsAt.getTime() <= last.endsAt.getTime()) {
      if (current.endsAt.getTime() > last.endsAt.getTime()) {
        last.endsAt = current.endsAt;
      }
    } else {
      merged.push({ startsAt: current.startsAt, endsAt: current.endsAt });
    }
  }
  return merged;
}

// Resolves the teaching windows for a date into UTC-ms intervals.
function resolveWindows(
  date: string,
  seasons: AvailabilitySeason[],
  overrides: AvailabilityOverride[],
  defaults: {
    defaultTeachesDays: number[];
    defaultStartTime: string;
    defaultEndTime: string;
  },
): Interval[] {
  return effectiveHours(date, seasons, overrides, defaults).map((window) => [
    laToUtc(date, window.start).getTime(),
    laToUtc(date, window.end).getTime(),
  ]);
}

// Returns true when any one-off closure in `poolClosures` OR any yearly
// closure in `yearlyClosures` covers `date` (inclusive). Used by the slot
// engine to short-circuit closed days and by the booking API (through
// `diagnoseSlotRejection`) to emit a dedicated error code.
function dateIsPoolClosed(
  date: string,
  poolClosures: SlotParams["poolClosures"],
  yearlyClosures: SlotParams["yearlyClosures"],
): boolean {
  if (poolClosures !== undefined) {
    if (poolClosures.some((c) => c.startDate <= date && date <= c.endDate)) {
      return true;
    }
  }
  if (yearlyClosures !== undefined) {
    if (yearlyClosures.some((rule) => yearlyClosureCoversDate(rule, date))) {
      return true;
    }
  }
  return false;
}

export function computeAvailableSlots(params: SlotParams): Slot[] {
  const {
    date,
    durationMinutes,
    locationId,
    existingLessons,
    blockedTimes,
    poolClosures,
    yearlyClosures,
    driveTimes,
    config,
    seasons,
    overrides,
    gcalBusyTimes,
    nowUtc,
    skipMinAdvance,
  } = params;

  if (dateIsPoolClosed(date, poolClosures, yearlyClosures)) return [];

  const windows = resolveWindows(date, seasons, overrides, config);
  if (windows.length === 0) return [];

  // Build forbidden intervals from lessons, blocked times, and GCal.
  const forbidden: Interval[] = [];

  for (const lesson of existingLessons) {
    const lessonStart = lesson.startsAt.getTime();
    const lessonEnd = lessonStart + lesson.durationMinutes * MIN_MS;

    forbidden.push([lessonStart, lessonEnd]);

    if (lesson.locationId !== locationId) {
      // Prevent a new slot at locationId from starting before travel from lesson pool arrives.
      const bufAfterMs = getTravelBufferMs(lesson.locationId, locationId, driveTimes, config.driveTimeBufferMinutes);
      if (bufAfterMs > 0) forbidden.push([lessonEnd, lessonEnd + bufAfterMs]);

      // Prevent a new slot at locationId from ending too close to next lesson at lesson pool.
      const bufBeforeMs = getTravelBufferMs(locationId, lesson.locationId, driveTimes, config.driveTimeBufferMinutes);
      if (bufBeforeMs > 0) forbidden.push([lessonStart - bufBeforeMs, lessonStart]);
    }
  }

  for (const bt of blockedTimes) {
    if (bt.locationId !== null && bt.locationId !== locationId) continue;
    forbidden.push([bt.startsAt.getTime(), bt.endsAt.getTime()]);
  }

  for (const gbt of gcalBusyTimes) {
    forbidden.push([gbt.startsAt.getTime(), gbt.endsAt.getTime()]);
  }

  const mergedForbidden = mergeIntervals(forbidden);

  // Daily lesson cap.
  const committedMinutes = existingLessons
    .filter((l) => getDateInLA(l.startsAt) === date)
    .reduce((sum, l) => sum + l.durationMinutes, 0);

  if (config.maxDailyLessonMinutes - committedMinutes < durationMinutes) return [];

  const durationMs = durationMinutes * MIN_MS;
  const slots: Slot[] = [];

  for (const window of windows) {
    for (const [gapStart, gapEnd] of subtractIntervals(window, mergedForbidden)) {
      const firstStart = Math.ceil(gapStart / FIFTEEN_MS) * FIFTEEN_MS;
      for (let t = firstStart; t + durationMs <= gapEnd; t += FIFTEEN_MS) {
        slots.push({ startsAt: new Date(t), endsAt: new Date(t + durationMs) });
      }
    }
  }

  // Booking advance window. When skipMinAdvance=true (coach-only), the
  // minimum collapses to "no earlier than now" — past slots are still filtered.
  const minStartMs = skipMinAdvance
    ? nowUtc.getTime()
    : nowUtc.getTime() + config.bookingMinAdvanceHours * 60 * MIN_MS;
  const windowEndDate = bookingWindowEnd(nowUtc, config.bookingMaxAdvanceWeeks);

  return slots
    .filter(
      (s) =>
        s.startsAt.getTime() >= minStartMs &&
        getDateInLA(s.startsAt) <= windowEndDate,
    )
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

// Explains WHY a specific slot (startsAt + durationMinutes + locationId) is not
// available. Called from the recheck inside POST /lessons and PATCH /lessons/:id
// after computeAvailableSlots has already returned no match, so one of these
// reasons is guaranteed to fire. The order mirrors the filter order inside
// computeAvailableSlots; the first reason encountered wins.
export type SlotRejectionReason =
  | "not_a_lesson_day"
  | "outside_teaching_hours"
  | "occupied"
  | "travel_buffer_violated"
  | "blocked_time"
  | "pool_closed"
  | "google_calendar_busy"
  | "daily_cap_exceeded"
  | "too_soon"
  | "too_far";

export function diagnoseSlotRejection(
  params: SlotParams,
  slotStartMs: number,
): SlotRejectionReason {
  const {
    date,
    durationMinutes,
    locationId,
    existingLessons,
    blockedTimes,
    poolClosures,
    yearlyClosures,
    driveTimes,
    config,
    seasons,
    overrides,
    gcalBusyTimes,
    nowUtc,
    skipMinAdvance,
  } = params;

  // Pool closures take precedence over season/override reasoning so parents
  // and the coach see a dedicated "Pool closed" message instead of a generic
  // outside-hours or blocked-time one.
  if (dateIsPoolClosed(date, poolClosures, yearlyClosures)) return "pool_closed";

  const slotEndMs = slotStartMs + durationMinutes * MIN_MS;
  const windows = resolveWindows(date, seasons, overrides, config);
  if (windows.length === 0) return "not_a_lesson_day";

  const insideWindow = windows.some(
    ([wStart, wEnd]) => slotStartMs >= wStart && slotEndMs <= wEnd,
  );
  if (!insideWindow) return "outside_teaching_hours";

  for (const lesson of existingLessons) {
    const lessonStart = lesson.startsAt.getTime();
    const lessonEnd = lessonStart + lesson.durationMinutes * MIN_MS;
    if (slotStartMs < lessonEnd && slotEndMs > lessonStart) {
      return "occupied";
    }
  }

  for (const lesson of existingLessons) {
    if (lesson.locationId === locationId) continue;
    const lessonStart = lesson.startsAt.getTime();
    const lessonEnd = lessonStart + lesson.durationMinutes * MIN_MS;
    const bufAfterMs = getTravelBufferMs(lesson.locationId, locationId, driveTimes, config.driveTimeBufferMinutes);
    const bufBeforeMs = getTravelBufferMs(locationId, lesson.locationId, driveTimes, config.driveTimeBufferMinutes);
    if (bufAfterMs > 0 && slotStartMs < lessonEnd + bufAfterMs && slotEndMs > lessonEnd) {
      return "travel_buffer_violated";
    }
    if (bufBeforeMs > 0 && slotStartMs < lessonStart && slotEndMs > lessonStart - bufBeforeMs) {
      return "travel_buffer_violated";
    }
  }

  for (const bt of blockedTimes) {
    if (bt.locationId !== null && bt.locationId !== locationId) continue;
    if (slotStartMs < bt.endsAt.getTime() && slotEndMs > bt.startsAt.getTime()) {
      return "blocked_time";
    }
  }

  for (const gbt of gcalBusyTimes) {
    if (slotStartMs < gbt.endsAt.getTime() && slotEndMs > gbt.startsAt.getTime()) {
      return "google_calendar_busy";
    }
  }

  const committedMinutes = existingLessons
    .filter((lesson) => getDateInLA(lesson.startsAt) === date)
    .reduce((sum, lesson) => sum + lesson.durationMinutes, 0);
  if (committedMinutes + durationMinutes > config.maxDailyLessonMinutes) {
    return "daily_cap_exceeded";
  }

  const minStartMs = skipMinAdvance
    ? nowUtc.getTime()
    : nowUtc.getTime() + config.bookingMinAdvanceHours * 60 * MIN_MS;
  const windowEndDate = bookingWindowEnd(nowUtc, config.bookingMaxAdvanceWeeks);
  if (slotStartMs < minStartMs) return "too_soon";
  if (getDateInLA(new Date(slotStartMs)) > windowEndDate) return "too_far";

  // Fall-through: unlikely but keeps the type total. Treat as outside hours
  // (e.g. a slot not on a 15-min boundary inside the window).
  return "outside_teaching_hours";
}

export function classifyDaySlots(params: SlotParams): SlotWithState[] {
  const {
    date,
    durationMinutes,
    locationId,
    existingLessons,
    blockedTimes,
    poolClosures,
    yearlyClosures,
    driveTimes,
    config,
    seasons,
    overrides,
    gcalBusyTimes,
    nowUtc,
    skipMinAdvance,
  } = params;

  if (dateIsPoolClosed(date, poolClosures, yearlyClosures)) return [];

  const windows = resolveWindows(date, seasons, overrides, config);
  if (windows.length === 0) return [];

  const forbidden: Interval[] = [];

  for (const lesson of existingLessons) {
    const lessonStart = lesson.startsAt.getTime();
    const lessonEnd = lessonStart + lesson.durationMinutes * MIN_MS;
    forbidden.push([lessonStart, lessonEnd]);
    if (lesson.locationId !== locationId) {
      const bufAfterMs = getTravelBufferMs(lesson.locationId, locationId, driveTimes, config.driveTimeBufferMinutes);
      if (bufAfterMs > 0) forbidden.push([lessonEnd, lessonEnd + bufAfterMs]);
      const bufBeforeMs = getTravelBufferMs(locationId, lesson.locationId, driveTimes, config.driveTimeBufferMinutes);
      if (bufBeforeMs > 0) forbidden.push([lessonStart - bufBeforeMs, lessonStart]);
    }
  }

  for (const bt of blockedTimes) {
    if (bt.locationId !== null && bt.locationId !== locationId) continue;
    forbidden.push([bt.startsAt.getTime(), bt.endsAt.getTime()]);
  }
  for (const gbt of gcalBusyTimes) forbidden.push([gbt.startsAt.getTime(), gbt.endsAt.getTime()]);

  const mergedForbidden = mergeIntervals(forbidden);

  const committedMinutes = existingLessons
    .filter((lesson) => getDateInLA(lesson.startsAt) === date)
    .reduce((sum, lesson) => sum + lesson.durationMinutes, 0);
  const capExceeded = committedMinutes + durationMinutes > config.maxDailyLessonMinutes;

  const durationMs = durationMinutes * MIN_MS;
  const nowMs = nowUtc.getTime();
  const minMs = skipMinAdvance
    ? nowMs
    : nowMs + config.bookingMinAdvanceHours * 60 * MIN_MS;
  const windowEndDate = bookingWindowEnd(nowUtc, config.bookingMaxAdvanceWeeks);

  const result: SlotWithState[] = [];

  for (const [windowStart, windowEnd] of windows) {
    const firstStart = Math.ceil(windowStart / FIFTEEN_MS) * FIFTEEN_MS;
    for (let t = firstStart; t + durationMs <= windowEnd; t += FIFTEEN_MS) {
      const slotEnd = t + durationMs;
      let state: SlotState;

      if (t < nowMs) {
        state = "past";
      } else if (t < minMs) {
        state = "too_soon";
      } else if (
        capExceeded ||
        mergedForbidden.some(([fStart, fEnd]) => t < fEnd && slotEnd > fStart)
      ) {
        state = "unavailable";
      } else if (getDateInLA(new Date(t)) > windowEndDate) {
        state = "not_open_yet";
      } else {
        state = "available";
      }

      result.push({ startsAt: new Date(t).toISOString(), state });
    }
  }

  return result;
}
