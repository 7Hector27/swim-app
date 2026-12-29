import type {
  CoachScheduleItem,
  CoachScheduleLessonItem,
  TeachingWindow,
} from "@swim-app/shared";

// Minutes-from-LA-midnight of an ISO timestamp. Uses the LA Intl parts so
// DST is handled correctly — midnight LA shifts in UTC twice a year.
export function laMinutesOfIso(iso: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(iso));
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  // Intl returns "24" for midnight in some locales; normalize.
  return (hour === 24 ? 0 : hour) * 60 + minute;
}

// "HH:MM" to minutes from midnight.
export function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
}

export interface OpenBlock {
  // Minutes from LA midnight.
  startMinutes: number;
  endMinutes: number;
}

// Open blocks inside the given teaching windows that are at least 1 hour long,
// after subtracting pending + approved lessons. Canceled/declined/completed/
// no_show do not block the day — only live-planning statuses do.
export function computeOpenBlocks(
  teachingWindows: TeachingWindow[],
  lessons: Array<{ startsAt: string; durationMinutes: number; status: string }>,
): OpenBlock[] {
  if (teachingWindows.length === 0) return [];

  const busy = lessons
    .filter((lesson) => lesson.status === "pending" || lesson.status === "approved")
    .map((lesson) => {
      const start = laMinutesOfIso(lesson.startsAt);
      return { start, end: start + lesson.durationMinutes };
    })
    .sort((a, b) => a.start - b.start);

  const out: OpenBlock[] = [];
  for (const window of teachingWindows) {
    let cursor = hhmmToMinutes(window.start);
    const windowEnd = hhmmToMinutes(window.end);
    for (const interval of busy) {
      if (interval.end <= cursor) continue;
      if (interval.start >= windowEnd) break;
      if (interval.start > cursor) {
        out.push({ startMinutes: cursor, endMinutes: Math.min(interval.start, windowEnd) });
      }
      cursor = Math.max(cursor, interval.end);
      if (cursor >= windowEnd) break;
    }
    if (cursor < windowEnd) {
      out.push({ startMinutes: cursor, endMinutes: windowEnd });
    }
  }

  return out.filter((block) => block.endMinutes - block.startMinutes >= 60);
}

// Format a minute count as a human duration using hours and minutes,
// never decimal hours. Examples:
//   0   → "0 min"
//   30  → "30 min"
//   60  → "1 hr"
//   75  → "1 hr 15 min"
//   120 → "2 hrs"
//   135 → "2 hrs 15 min"
// Used in the day card header, day strip "<N> hrs booked" lines, week
// column headers, and the hero meta. The old decimal form
// ("0.5 of 4.5 hrs") was switched out because Jason reads schedules as
// clock durations, not fractions.
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  if (hours === 0) return `${mins} min`;
  const hoursLabel = `${hours} ${hours === 1 ? "hr" : "hrs"}`;
  if (mins === 0) return hoursLabel;
  return `${hoursLabel} ${mins} min`;
}

// "3:00 PM" from a minutes-from-midnight integer.
export function formatMinutesAsTime(minutes: number): string {
  const hour24 = Math.floor(minutes / 60);
  const min = minutes % 60;
  const period = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const mm = min.toString().padStart(2, "0");
  return `${hour12}:${mm} ${period}`;
}

// "3 to 4" style — strips round-minute ":00" and omits the shared AM/PM suffix
// when both ends share it. Used for inline "Open <start> to <end>" labels.
export function formatOpenRange(startMinutes: number, endMinutes: number): string {
  const startLabel = formatMinutesAsTime(startMinutes);
  const endLabel = formatMinutesAsTime(endMinutes);
  const startPeriod = startLabel.slice(-2);
  const endPeriod = endLabel.slice(-2);
  const startClean = stripRoundMinutes(startLabel.slice(0, -3));
  const endClean = stripRoundMinutes(endLabel.slice(0, -3));
  if (startPeriod === endPeriod) {
    return `${startClean} to ${endClean} ${endPeriod}`;
  }
  return `${startClean} ${startPeriod} to ${endClean} ${endPeriod}`;
}

function stripRoundMinutes(label: string): string {
  return label.replace(/:00$/, "");
}

// Builds the ISO timestamp of a given LA-local minute-of-day for `date`.
// Used by the "Book this time" link to prefill /coach/book with the start.
export function laIsoForMinute(date: string, minutes: number): string {
  // Represent the LA-local time as a UTC timestamp by anchoring against the
  // day's existing LA offset. We derive the offset from noon LA of `date`:
  // midnight can land on a DST boundary and skip an hour.
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const noonUtc = Date.UTC(year, month - 1, day, 12);
  const noonLaMinutes = laMinutesOfIso(new Date(noonUtc).toISOString());
  const offsetMinutes = 12 * 60 - noonLaMinutes;
  const targetUtc = noonUtc + (minutes - 12 * 60) * 60_000 + offsetMinutes * 60_000;
  return new Date(targetUtc).toISOString();
}

// Total pending + approved lesson minutes on a day — the "<booked>" side of
// the "<booked> of <open> hrs" meta line.
export function bookedMinutes(lessons: Array<{ durationMinutes: number; status: string }>): number {
  return lessons
    .filter((lesson) => lesson.status === "pending" || lesson.status === "approved")
    .reduce((sum, lesson) => sum + lesson.durationMinutes, 0);
}

// Teaching-window span in minutes. "<open>" side of the meta line.
export function teachingMinutes(windows: TeachingWindow[]): number {
  return windows.reduce(
    (sum, window) => sum + (hhmmToMinutes(window.end) - hhmmToMinutes(window.start)),
    0,
  );
}

// "1.5 of 4.5 hrs" style — decimal when the minutes don't divide evenly.
export function formatHours(minutes: number): string {
  const hours = minutes / 60;
  return Number.isInteger(hours) ? `${hours}` : hours.toFixed(1);
}

// Extract just the lesson items from a schedule response.
export function pickLessonItems(items: CoachScheduleItem[]): CoachScheduleLessonItem[] {
  return items.filter(
    (item): item is CoachScheduleLessonItem => item.type === "lesson",
  );
}
