// Pure date, time, and availability helpers for the coach time picker. No
// "use client" directive, so server pages and other content folders can
// import them too.

import { fromZonedTime } from "date-fns-tz";
import type { WeekAvailabilityResponse, WeekDayAvailability } from "@swim-app/shared";

import { addDays, mondayOf } from "@/lib/calendarDate";

const LA_TIME_ZONE = "America/Los_Angeles";

// Minimum a lesson needs for the custom-time overlap check.
export interface CoachWeekLesson {
  startsAtUtc: string;
  durationMinutes: number;
  locationName: string;
}

export interface LocalOverlapCheck {
  overlaps: boolean;
  overlapLabel?: string;
}

// Converts a (date, time) in America/Los_Angeles to a UTC ISO string via
// date-fns-tz. Replaces an earlier hand-rolled probe that added a raw +7h
// (PDT) guess to pick the DST side; on a PST/PDT fall-back night the probe
// could land on the wrong side of the ambiguous hour and emit a UTC time
// one hour off.
//
// Fall-back ambiguity policy: the clock sees 01:00 to 02:00 LA twice (first
// as PDT, then as PST). `fromZonedTime` resolves this to the first
// occurrence (PDT). Spring-forward gap: 02:00 to 03:00 LA does not exist;
// `fromZonedTime` maps those minutes forward into PDT.
export function laDateTimeToUtcIso(date: string, timeHHMM: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = timeHHMM.split(":").map(Number);
  if (!year || !month || !day || hour === undefined || minute === undefined) return "";
  if (Number.isNaN(hour) || Number.isNaN(minute)) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  const wallClock = `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00`;
  return fromZonedTime(wallClock, LA_TIME_ZONE).toISOString();
}

// LA calendar date (YYYY-MM-DD) of a UTC instant.
export function laDateOfIso(isoUtc: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: LA_TIME_ZONE }).format(new Date(isoUtc));
}

// LA wall-clock time of a UTC instant as zero-padded 24-hour "HH:MM".
export function laTimeOfIso(isoUtc: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: LA_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(isoUtc));
}

// "4:30 PM"
export function formatLessonTime(isoUtc: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(isoUtc));
}

// "4:30", for the small pill on a picked day tile.
export function formatShortTime(isoUtc: string): string {
  return formatLessonTime(isoUtc).replace(/\s?[AP]M$/, "");
}

// "16:30" to "4:30 PM"
export function formatTimeOption(timeHHMM: string): string {
  const [hour = 0, minute = 0] = timeHHMM.split(":").map(Number);
  const period = hour >= 12 ? "PM" : "AM";
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${period}`;
}

function formatDate(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

// "Tue, Dec 29"
export function formatDateShort(date: string): string {
  return formatDate(date, { weekday: "short", month: "short", day: "numeric" });
}

// "Tuesday, Dec 29"
export function formatDateLong(date: string): string {
  const weekday = formatDate(date, { weekday: "long" });
  return `${weekday}, ${formatDate(date, { month: "short", day: "numeric" })}`;
}

export function formatWeekdayShort(date: string): string {
  return formatDate(date, { weekday: "short" });
}

// "This week", "Next week", "In 3 weeks"
export function weekDistanceLabel(monday: string, today: string): string {
  const millisecondsPerWeek = 7 * 24 * 60 * 60 * 1000;
  const weeksAway = Math.round(
    (Date.parse(`${monday}T12:00:00Z`) - Date.parse(`${mondayOf(today)}T12:00:00Z`)) /
      millisecondsPerWeek,
  );
  if (weeksAway <= 0) return "This week";
  if (weeksAway === 1) return "Next week";
  return `In ${weeksAway} weeks`;
}

export function openStarts(day: WeekDayAvailability | null): string[] {
  if (day === null) return [];
  return day.slots.filter((slot) => slot.state === "available").map((slot) => slot.startsAt);
}

export function weekHasOpenTime(week: WeekAvailabilityResponse): boolean {
  return week.days.some((day) => openStarts(day).length > 0);
}

// The week with one start time taken out. Reschedule asks the server to
// ignore the lesson being moved, so its own slot comes back as open. Taking
// it out here keeps it out of every open count and default day.
export function withoutStart(
  week: WeekAvailabilityResponse,
  startsAt: string | undefined,
): WeekAvailabilityResponse {
  if (startsAt === undefined) return week;
  const startMs = Date.parse(startsAt);
  return {
    ...week,
    days: week.days.map((day) => ({
      ...day,
      slots: day.slots.filter((slot) => Date.parse(slot.startsAt) !== startMs),
    })),
  };
}

// Day the picker shows when the coach hasn't tapped one in this week: the
// first day with an open time, else the first day still selectable.
export function defaultDayOfWeek(week: WeekAvailabilityResponse): string | null {
  const firstOpen = week.days.find((day) => openStarts(day).length > 0);
  if (firstOpen) return firstOpen.date;
  return week.days.find((day) => day.dayState === "open")?.date ?? null;
}

export type DayTileKind = "open" | "full" | "off" | "pool_closed" | "past" | "not_open_yet";

export function dayTileKind(day: WeekDayAvailability): DayTileKind {
  if (day.dayState === "past") return "past";
  if (day.poolClosure !== undefined) return "pool_closed";
  if (day.dayState === "closed") return "off";
  if (day.dayState === "not_open_yet") return "not_open_yet";
  return openStarts(day).length > 0 ? "open" : "full";
}

export function dayTileLabel(day: WeekDayAvailability): string {
  switch (dayTileKind(day)) {
    case "past":
      return "Past";
    case "pool_closed":
      return "Pool closed";
    case "off":
      return "Day off";
    case "not_open_yet":
      return "Not yet";
    case "full":
      return "Full";
    case "open":
      return `${openStarts(day).length} open`;
  }
}

// Every 15-minute step in a day, minus the ones already past when `date` is
// today in LA.
export function timeOptionsFor(date: string, today: string, nowMs: number): string[] {
  const options: string[] = [];
  const nowTime = laTimeOfIso(new Date(nowMs).toISOString());
  for (let minutes = 0; minutes < 24 * 60; minutes += 15) {
    const hour = String(Math.floor(minutes / 60)).padStart(2, "0");
    const option = `${hour}:${String(minutes % 60).padStart(2, "0")}`;
    if (date === today && option <= nowTime) continue;
    options.push(option);
  }
  return options;
}

// Mirrors the server's hard reject (ADR 029): no lesson may overlap another
// at ANY pool. Runs against every lesson in the week so the coach learns
// before submitting; the server still has the final say.
export function detectLocalOverlap(args: {
  startsAtUtc: string;
  durationMinutes: number;
  existing: readonly CoachWeekLesson[];
}): LocalOverlapCheck {
  const newStart = new Date(args.startsAtUtc).getTime();
  const newEnd = newStart + args.durationMinutes * 60_000;
  const overlapping = args.existing.find((lesson) => {
    const existingStart = new Date(lesson.startsAtUtc).getTime();
    const existingEnd = existingStart + lesson.durationMinutes * 60_000;
    return newStart < existingEnd && existingStart < newEnd;
  });
  if (!overlapping) return { overlaps: false };
  const when = `${formatDateShort(laDateOfIso(overlapping.startsAtUtc))}, ${formatLessonTime(overlapping.startsAtUtc)}`;
  return {
    overlaps: true,
    overlapLabel: `Overlaps the ${when} lesson at ${overlapping.locationName}. Pick a different time.`,
  };
}

// Mondays from `firstMonday` through the week holding `lastDate`.
export function mondaysThrough(firstMonday: string, lastDate: string): string[] {
  const mondays: string[] = [];
  for (let monday = firstMonday; monday <= lastDate; monday = addDays(monday, 7)) {
    mondays.push(monday);
  }
  return mondays;
}
