import type {
  BulkCancelPreviewBody,
  BulkCancelPreviewLesson,
  BulkCancelPreviewResponse,
} from "@swim-app/shared";
import { formatDateRange, laCalendarDate } from "@swim-app/shared";
import { addDays, mondayOf } from "@/lib/calendarDate";
import { formatDollars } from "@/lib/formatDollars";

export type QuickRange = "today" | "tomorrow" | "week" | "custom";
export type TimeMode = "all_day" | "between";
export type BlockScope = "window" | "whole_day";

export interface DateRange {
  startDate: string;
  endDate: string;
}

export interface CancelForm extends DateRange {
  quickRange: QuickRange;
  // Empty string means every pool.
  locationId: string;
  timeMode: TimeMode;
  startTime: string;
  endTime: string;
  message: string;
  blockRange: boolean;
  blockScope: BlockScope;
}

export interface LessonDayGroup {
  laDate: string;
  lessons: BulkCancelPreviewLesson[];
}

// Mirrors BULK_CANCEL_MAX_RANGE_DAYS in the API (ADR 033).
export const MAX_RANGE_DAYS = 90;

const LA_TIME_ZONE = "America/Los_Angeles";

// "This week" runs from today through Sunday, since past days can't be canceled.
export function rangeForQuickRange(
  quickRange: Exclude<QuickRange, "custom">,
  today: string,
): DateRange {
  if (quickRange === "today") return { startDate: today, endDate: today };
  if (quickRange === "tomorrow") {
    const tomorrow = addDays(today, 1);
    return { startDate: tomorrow, endDate: tomorrow };
  }
  return { startDate: today, endDate: addDays(mondayOf(today), 6) };
}

export function quickRangeForDates(range: DateRange, today: string): QuickRange {
  for (const quickRange of ["today", "tomorrow", "week"] as const) {
    const candidate = rangeForQuickRange(quickRange, today);
    if (candidate.startDate === range.startDate && candidate.endDate === range.endDate) {
      return quickRange;
    }
  }
  return "custom";
}

export function dateError(range: DateRange, today: string): string | null {
  if (range.startDate < today || range.endDate < today) return "Pick today or a later date.";
  if (range.endDate < range.startDate) return "The To date must be on or after the From date.";
  if (range.endDate > addDays(range.startDate, MAX_RANGE_DAYS - 1)) {
    return `Pick a range of ${MAX_RANGE_DAYS} days or less.`;
  }
  return null;
}

export function timeError(
  form: Pick<CancelForm, "timeMode" | "startTime" | "endTime">,
): string | null {
  if (form.timeMode === "all_day") return null;
  return form.endTime > form.startTime ? null : "The end time must be after the start time.";
}

// The part of the form that decides which lessons match. Null while invalid.
export function previewBodyFor(form: CancelForm, today: string): BulkCancelPreviewBody | null {
  if (dateError(form, today) !== null || timeError(form) !== null) return null;
  return {
    startDate: form.startDate,
    endDate: form.endDate,
    ...(form.locationId !== "" && { locationId: form.locationId }),
    ...(form.timeMode === "between" && { startTime: form.startTime, endTime: form.endTime }),
  };
}

// "Wed, Dec 30"
export function formatDay(laDate: string): string {
  const [year, month, day] = laDate.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function splitTime(hhmm: string): { clock: string; period: "AM" | "PM" } {
  const [hour, minute] = hhmm.split(":").map(Number) as [number, number];
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return {
    clock: minute === 0 ? `${displayHour}` : `${displayHour}:${String(minute).padStart(2, "0")}`,
    period: hour >= 12 ? "PM" : "AM",
  };
}

// "4 to 6 PM", "11 AM to 1 PM", "4:15 to 6 PM"
export function formatWindow(startTime: string, endTime: string): string {
  const start = splitTime(startTime);
  const end = splitTime(endTime);
  const startLabel =
    start.period === end.period ? start.clock : `${start.clock} ${start.period}`;
  return `${startLabel} to ${end.clock} ${end.period}`;
}

// "4:00 to 4:30 PM", "11:45 AM to 12:15 PM"
export function formatLessonTime(startsAt: string, durationMinutes: number): string {
  const start = new Date(startsAt);
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: LA_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
  });
  const [startClock, startPeriod] = formatter.format(start).split(/\s/);
  const [endClock, endPeriod] = formatter.format(end).split(/\s/);
  const startLabel = startPeriod === endPeriod ? startClock : `${startClock} ${startPeriod}`;
  return `${startLabel} to ${endClock} ${endPeriod}`;
}

// What gets blocked, as a phrase: "4 to 6 PM on Wed, Dec 30", "all of Wed,
// Dec 30", "4 to 6 PM each day, Dec 30 to Jan 2", "all day, Dec 30 to Jan 2".
// Null when blocking is off or the form isn't valid yet. A picked pool is
// named because only that pool gets blocked.
export function blockPhrase(
  form: CancelForm,
  today: string,
  poolName: string | null,
): string | null {
  if (!form.blockRange || previewBodyFor(form, today) === null) return null;
  const blocksWindow = form.timeMode === "between" && form.blockScope === "window";
  const window = formatWindow(form.startTime, form.endTime);
  const poolSuffix = poolName === null ? "" : ` at ${poolName}`;
  if (form.startDate === form.endDate) {
    const day = formatDay(form.startDate);
    return `${blocksWindow ? `${window} on` : "all of"} ${day}${poolSuffix}`;
  }
  const range = formatDateRange(form.startDate, form.endDate);
  return `${blocksWindow ? `${window} each day` : "all day"}, ${range}${poolSuffix}`;
}

export function capitalizeSentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

// "Cancel 2 lessons, decline 1 request"
export function cancelButtonLabel(lessonCount: number, requestCount: number): string {
  const lessonPart = `cancel ${countLabel(lessonCount, "lesson", "lessons")}`;
  const requestPart = `decline ${countLabel(requestCount, "request", "requests")}`;
  if (lessonCount > 0 && requestCount > 0) return capitalizeSentence(`${lessonPart}, ${requestPart}`);
  if (lessonCount > 0) return capitalizeSentence(lessonPart);
  if (requestCount > 0) return capitalizeSentence(requestPart);
  return "Nothing to cancel";
}

export function totalRefundCents(preview: BulkCancelPreviewResponse): number {
  return preview.perHouseholdRefunds.reduce((sum, refund) => sum + refund.totalRefundCents, 0);
}

// "$120" for whole dollars, "$67.50" otherwise.
export function formatCompactDollars(cents: number): string {
  return formatDollars(cents).replace(/\.00$/, "");
}

// The summary under the lesson list, also reused in the confirm step.
export function outcomeSentences(input: {
  familyCount: number;
  hasMessage: boolean;
  refundCents: number;
  blocked: string | null;
}): string {
  const emails = input.familyCount === 1 ? "1 family gets one email" : `${input.familyCount} families get one email each`;
  const sentences = [`${emails}${input.hasMessage ? ", with your message" : ""}.`];
  if (input.refundCents > 0) sentences.push("Refunds go back to their balance.");
  if (input.blocked !== null) sentences.push(`${capitalizeSentence(input.blocked)} gets blocked.`);
  return sentences.join(" ");
}

export function groupLessonsByDay(lessons: BulkCancelPreviewLesson[]): LessonDayGroup[] {
  const groups = new Map<string, BulkCancelPreviewLesson[]>();
  for (const lesson of lessons) {
    const laDate = laCalendarDate(new Date(lesson.startsAt));
    groups.set(laDate, [...(groups.get(laDate) ?? []), lesson]);
  }
  return Array.from(groups, ([laDate, dayLessons]) => ({ laDate, lessons: dayLessons }));
}

export function confirmErrorMessage(code: string): string {
  if (code === "no_lessons_in_range") return "Nothing is booked in this range anymore.";
  if (code === "start_date_in_past") return "The From date has passed. Pick today or a later date.";
  if (code === "range_too_large") return `Pick a range of ${MAX_RANGE_DAYS} days or less.`;
  if (code === "network") return "We couldn't reach the server. Check your connection and try again.";
  return "Something went wrong and we couldn't confirm the cancellation. Check the schedule, then try again.";
}
