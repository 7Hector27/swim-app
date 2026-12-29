import type { AvailabilitySeason, SeasonWithIsCurrent } from "@swim-app/shared";
import { findActiveSeasonId } from "@swim-app/shared";

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const WEEKDAY_SET = new Set([1, 2, 3, 4, 5]);
const WEEKEND_SET = new Set([6, 7]);

export function formatTeachesDays(days: readonly number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length === 7) return "Every day";
  const isWeekdaysOnly = sorted.every((day) => WEEKDAY_SET.has(day)) && sorted.length === 5;
  if (isWeekdaysOnly) return "Weekdays";
  const isWeekendsOnly = sorted.every((day) => WEEKEND_SET.has(day)) && sorted.length === 2;
  if (isWeekendsOnly) return "Weekends";
  return sorted.map((day) => WEEKDAY_LABELS[day - 1]).join(", ");
}

// Converts "15:00" -> "3:00 pm", nullable passthrough.
export function formatTime12(time: string | null): string {
  if (time === null) return "-";
  const [hoursStr, minutesStr] = time.split(":") as [string, string];
  const hours = Number(hoursStr);
  const minutes = minutesStr;
  const period = hours >= 12 ? "pm" : "am";
  const displayHours = hours % 12 === 0 ? 12 : hours % 12;
  return `${displayHours}:${minutes} ${period}`;
}

export function isValidDateIso(dateIso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return false;
  const [year, month, day] = dateIso.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() + 1 === month &&
    date.getUTCDate() === day
  );
}

// "2026-10-15" -> "Oct 15". Returns "" for empty or invalid input.
export function formatMonthDay(dateIso: string): string {
  if (!isValidDateIso(dateIso)) return "";
  const [year, month, day] = dateIso.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).format(date);
}

// "2026-10-15" -> "Oct 15, 2026". Returns "" for empty or invalid input.
export function formatMonthDayYear(dateIso: string): string {
  if (!isValidDateIso(dateIso)) return "";
  const [year, month, day] = dateIso.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

// Weekday short label for a YYYY-MM-DD date (LA calendar). Returns "" for invalid input.
export function weekdayShort(dateIso: string): string {
  if (!isValidDateIso(dateIso)) return "";
  const [year, month, day] = dateIso.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }).format(date);
}

export function dayOfMonth(dateIso: string): number {
  return Number(dateIso.slice(8, 10));
}

export function formatWindowRange(start: string, end: string): string {
  return `${formatTime12(start)} to ${formatTime12(end)}`;
}

// "2026-06-15T18:00:00-07:00" -> { date: "Jun 15", time: "6:00 pm" } in LA.
export function formatLessonLA(isoWithOffset: string): { date: string; time: string } {
  const date = new Date(isoWithOffset);
  const dateLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
  }).format(date);
  const timeLabel = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })
    .format(date)
    .toLowerCase()
    .replace(" ", " ");
  return { date: dateLabel, time: timeLabel };
}

// "2026-12-21", "2026-12-28" → "Dec 21 to Dec 28" (or "Dec 21" for a
// single-day closure). Both dates are LA calendar dates (YYYY-MM-DD) with no
// time component, so new Date() at noon avoids any TZ off-by-one.
export function formatDateRangeLA(startDate: string, endDate: string): string {
  const format = (iso: string): string =>
    new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
    }).format(new Date(`${iso}T12:00:00`));
  if (startDate === endDate) return format(startDate);
  return `${format(startDate)} to ${format(endDate)}`;
}

export function joinNames(names: readonly string[]): string {
  if (names.length === 0) return "No swimmers";
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

export function seasonHasDifferentWeekendStart(season: AvailabilitySeason): boolean {
  return (
    season.weekdayStartTime !== null &&
    season.weekendStartTime !== null &&
    season.weekdayStartTime !== season.weekendStartTime
  );
}

// Thin convenience wrapper over the shared findActiveSeasonId so the
// web layer doesn't have to re-import it every place it wants to map a
// list of seasons onto SeasonWithIsCurrent. The actual Current rule
// (startDate <= today <= endDate, latest-start tie-break) lives in
// @swim-app/shared/src/lib/findActiveSeasonId.ts — one source of truth
// shared with the API's /coach/seasons responses.
export function withIsCurrent(
  seasons: readonly AvailabilitySeason[],
  today: string,
): SeasonWithIsCurrent[] {
  const activeId = findActiveSeasonId(seasons, today);
  return seasons.map((season) => ({
    ...season,
    isCurrent: season.id === activeId,
  }));
}

// "15:00" -> { hour: 3, minute: 0, period: "PM" }
function parseHM(time: string): { hour: number; minute: number; period: "AM" | "PM" } {
  const [hoursStr, minutesStr] = time.split(":") as [string, string];
  const hours = Number(hoursStr);
  const minute = Number(minutesStr);
  const period: "AM" | "PM" = hours >= 12 ? "PM" : "AM";
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  return { hour, minute, period };
}

function timePart(hour: number, minute: number): string {
  return minute === 0 ? `${hour}` : `${hour}:${String(minute).padStart(2, "0")}`;
}

// "15:00", "19:00" -> "3 to 7 PM"; "09:00", "13:00" -> "9 AM to 1 PM";
// "15:30", "19:00" -> "3:30 to 7 PM". Drops :00, uppercases AM/PM, and
// collapses the first AM/PM when start and end share a period.
export function formatHourRange(start: string, end: string): string {
  const a = parseHM(start);
  const b = parseHM(end);
  const left = timePart(a.hour, a.minute);
  const right = `${timePart(b.hour, b.minute)} ${b.period}`;
  if (a.period === b.period) return `${left} to ${right}`;
  return `${left} ${a.period} to ${right}`;
}

// "15:00", "19:00" -> "4 hrs"; "15:30", "19:00" -> "3.5 hrs".
export function hoursBetween(start: string, end: string): number {
  const a = parseHM(start);
  const b = parseHM(end);
  const startMin = (a.period === "AM" ? (a.hour === 12 ? 0 : a.hour) : a.hour === 12 ? 12 : a.hour + 12) * 60 + a.minute;
  const endMin = (b.period === "AM" ? (b.hour === 12 ? 0 : b.hour) : b.hour === 12 ? 12 : b.hour + 12) * 60 + b.minute;
  return Math.max(0, endMin - startMin) / 60;
}

// Renders a day run as the actual day labels. "Mon to Fri" for 3+ contiguous
// days, "Sat, Sun" for a 2-day run, "Sat" for one. Never "Weekdays/Weekends".
export function formatDayGroupShort(days: readonly number[]): string {
  const LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length === 0) return "";
  if (sorted.length === 1) return LABELS[sorted[0]! - 1] ?? "";
  const contiguous = sorted.every(
    (day, index) => index === 0 || day === sorted[index - 1]! + 1,
  );
  if (contiguous && sorted.length >= 3) {
    return `${LABELS[sorted[0]! - 1]} to ${LABELS[sorted[sorted.length - 1]! - 1]}`;
  }
  return sorted.map((day) => LABELS[day - 1]).join(", ");
}

// Literal day list for a season's teaches line (no "Weekdays"/"Weekends"
// abbreviation). If any weekday is dropped we append "· Monday off" style,
// mirroring the mock's "Mon to Sat · Sunday off" phrasing.
export function formatTeachesDaysLiteral(days: readonly number[]): string {
  const WEEK = [1, 2, 3, 4, 5, 6, 7];
  const LABELS_FULL = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
  ] as const;
  const set = new Set(days);
  if (set.size === 7) return "Every day";
  const teaching = WEEK.filter((day) => set.has(day));
  if (teaching.length === 0) return "No days";
  const missing = WEEK.filter((day) => !set.has(day));
  const taughtLine = formatDayGroupShort(teaching);
  // Only tack on "· <day> off" when exactly one day is missing to keep the
  // phrasing short. With two or more gaps the list of taught days already
  // reads cleanly on its own.
  if (missing.length === 1) {
    return `${taughtLine} · ${LABELS_FULL[missing[0]! - 1]} off`;
  }
  return taughtLine;
}

export function addDaysIso(dateIso: string, offset: number): string {
  if (!isValidDateIso(dateIso)) return "";
  const [year, month, day] = dateIso.split("-").map(Number) as [number, number, number];
  const next = new Date(Date.UTC(year, month - 1, day + offset));
  const yyyy = next.getUTCFullYear();
  const mm = String(next.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(next.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}
