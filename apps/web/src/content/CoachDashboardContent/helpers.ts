// Small pure helpers shared between the coach dashboard server page and
// its client cards. Kept as a plain module (no "use client" / no
// "server-only") so both sides can import it. Nothing here reaches into
// a DB or Request — formatting only.

import type { CoachScheduleLessonItem } from "@swim-app/shared";
import { laCalendarDate } from "@swim-app/shared";

// Advance an LA calendar date ("YYYY-MM-DD") by N days without crossing
// through a Date object's local timezone (which would shift relative to
// UTC on DST days).
function addDaysISO(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split("-").map(Number) as [number, number, number];
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return utc.toISOString().slice(0, 10);
}

export function greetingFor(now: Date, timeZone = "America/Los_Angeles"): string {
  // Build a simple "Good morning / afternoon / evening" from the hour in
  // the given timezone. Uses Intl to avoid a Date-object race between
  // server and client. Hours bucket:
  //   < 12  → morning
  //   12–17 → afternoon
  //   >= 18 → evening
  const hourString = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    hour12: false,
  }).format(now);
  const hour = Number.parseInt(hourString, 10);
  if (Number.isNaN(hour) || hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function dateEyebrow(now: Date, timeZone = "America/Los_Angeles"): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "short",
    day: "numeric",
  })
    .format(now)
    .toUpperCase();
}

// "2 min ago", "3 hr ago", "2 days ago". Clamped to whole units — we
// never say "just now" because every request-list timestamp in this
// app is from a stored row (not the current tick), and the mock shows
// coarse grains only.
export function timeAgo(fromIso: string, nowMs: number): string {
  const startMs = new Date(fromIso).getTime();
  const deltaMs = Math.max(0, nowMs - startMs);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (deltaMs < hour) {
    const mins = Math.max(1, Math.floor(deltaMs / minute));
    return `${mins} min ago`;
  }
  if (deltaMs < day) {
    const hours = Math.floor(deltaMs / hour);
    return `${hours} hr ago`;
  }
  const days = Math.floor(deltaMs / day);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

// "Wed, Dec 30 · 5:00 PM · 60 min" line for booking-request rows.
export function formatBookingWhen(iso: string, durationMinutes: number): string {
  const whenFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const parts = whenFmt.formatToParts(new Date(iso));
  // Rebuild as "Wed, Dec 30 · 5:00 PM" to match the mock's separator.
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  const hour = parts.find((part) => part.type === "hour")?.value ?? "";
  const minute = parts.find((part) => part.type === "minute")?.value ?? "";
  const dayPeriod = parts.find((part) => part.type === "dayPeriod")?.value ?? "";
  return `${weekday}, ${month} ${day} · ${hour}:${minute} ${dayPeriod} · ${durationMinutes} min`;
}

export function formatLessonMeta(iso: string, pool: string): string {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return `${fmt.format(new Date(iso))} · ${pool}`;
}

// "1 hr 20 min" / "25 min" countdown for the Next lesson card.
export function startsInLabel(iso: string, nowMs: number): string {
  const startMs = new Date(iso).getTime();
  const deltaMs = startMs - nowMs;
  if (deltaMs <= 0) return "starting now";
  const minute = 60_000;
  const hour = 60 * minute;
  const hours = Math.floor(deltaMs / hour);
  const mins = Math.round((deltaMs % hour) / minute);
  if (hours === 0) return `starts in ${mins} min`;
  if (mins === 0) return hours === 1 ? "starts in 1 hr" : `starts in ${hours} hr`;
  return `starts in ${hours} hr ${mins} min`;
}

// The soonest approved lesson that hasn't started yet, or null.
export function pickNextLesson(
  items: CoachScheduleLessonItem[],
  nowMs: number,
): CoachScheduleLessonItem | null {
  const upcoming = items
    .filter((item) => item.lesson.status === "approved")
    .filter((item) => Date.parse(item.lesson.startsAt) >= nowMs)
    .sort(
      (first, second) =>
        Date.parse(first.lesson.startsAt) - Date.parse(second.lesson.startsAt),
    );
  return upcoming[0] ?? null;
}

// "Tomorrow" / "Fri" for a lesson on another LA calendar day; null when it is
// today, since the clock time alone implies that. `startsAt` is a UTC
// timestamp, so its date part can't be compared with an LA date directly.
export function lessonDayPrefix(startsAt: string, today: string): string | null {
  const start = new Date(startsAt);
  const lessonDate = laCalendarDate(start);
  if (lessonDate === today) return null;
  if (lessonDate === addDaysISO(today, 1)) return "Tomorrow";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
  }).format(start);
}
