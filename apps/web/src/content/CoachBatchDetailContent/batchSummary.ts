import type { CoachBatchDetail, CoachBatchLesson, LessonStatus } from "@swim-app/shared";

import { formatDollars } from "@/lib/formatDollars";

export type StatusTone = "success" | "pending" | "neutral";

const LA_TIME_ZONE = "America/Los_Angeles";

const STATUS_LABELS: Record<LessonStatus, string> = {
  approved: "Confirmed",
  pending: "Request",
  completed: "Done",
  canceled: "Canceled",
  declined: "Declined",
  expired: "Expired",
  no_show: "No-show",
};

// Order the parts of a mixed tag read in.
const STATUS_ORDER = Object.keys(STATUS_LABELS) as LessonStatus[];

const WAS_CONFIRMED: LessonStatus[] = ["approved", "completed", "no_show"];
const MUTED: LessonStatus[] = ["canceled", "declined", "expired"];

export function lessonStatusLabel(status: LessonStatus): string {
  return STATUS_LABELS[status];
}

export function isMutedStatus(status: LessonStatus): boolean {
  return MUTED.includes(status);
}

export function pluralize(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

// "All confirmed", "3 requests", or a mix like "2 confirmed · 1 request".
export function summarizeStatuses(lessons: CoachBatchLesson[]): {
  label: string;
  tone: StatusTone;
} {
  const counts = STATUS_ORDER.map((status) => ({
    status,
    count: lessons.filter((lesson) => lesson.status === status).length,
  })).filter((entry) => entry.count > 0);

  const tone: StatusTone = counts.some((entry) => entry.status === "pending")
    ? "pending"
    : counts.some((entry) => entry.status === "approved")
      ? "success"
      : "neutral";

  const onlyEntry = counts.length === 1 ? counts[0] : undefined;
  if (onlyEntry && onlyEntry.status !== "pending") {
    const label = STATUS_LABELS[onlyEntry.status];
    return { label: onlyEntry.count === 1 ? label : `All ${label.toLowerCase()}`, tone };
  }

  const label = counts
    .map(({ status, count }) =>
      status === "pending"
        ? pluralize(count, "request")
        : `${count} ${STATUS_LABELS[status].toLowerCase()}`,
    )
    .join(" · ");
  return { label, tone };
}

// True while nothing in the batch has been confirmed: open requests, or
// requests that were all turned down.
export function isStillRequested(lessons: CoachBatchLesson[]): boolean {
  if (lessons.some((lesson) => WAS_CONFIRMED.includes(lesson.status))) return false;
  return lessons.some((lesson) => ["pending", "declined", "expired"].includes(lesson.status));
}

export function formatDateRange(lessons: CoachBatchLesson[]): string {
  const firstLesson = lessons[0];
  const lastLesson = lessons[lessons.length - 1];
  if (!firstLesson || !lastLesson) return "";
  const firstDate = formatShortDate(firstLesson.startsAt);
  const lastDate = formatShortDate(lastLesson.startsAt);
  return firstDate === lastDate ? firstDate : `${firstDate} to ${lastDate}`;
}

export function uniqueSwimmerNames(lessons: CoachBatchLesson[]): string[] {
  const nameById = new Map(
    lessons
      .flatMap((lesson) => lesson.swimmers)
      .map((swimmer) => [swimmer.swimmerId, `${swimmer.firstName} ${swimmer.lastName}`]),
  );
  return Array.from(nameById.values());
}

export function uniquePoolNames(lessons: CoachBatchLesson[]): string[] {
  return Array.from(new Set(lessons.map((lesson) => lesson.locationName)));
}

export function formatLengths(lessons: CoachBatchLesson[]): string {
  const lengths = lessons.map((lesson) => lesson.durationMinutes);
  if (lengths.length === 0) return "";
  const shortest = Math.min(...lengths);
  const longest = Math.max(...lengths);
  if (shortest !== longest) return `${shortest} to ${longest} min`;
  return lengths.length === 1 ? `${shortest} min` : `${shortest} min each`;
}

export function sumCharges(lessons: CoachBatchLesson[]): number {
  return lessons.reduce((total, lesson) => total + (lesson.chargeAmountCents ?? 0), 0);
}

// Requests are paid for at booking (ADR 036), so an open request already holds
// money from the balance. Refunded lessons no longer count toward the amount.
export function formatChargeValue(lessons: CoachBatchLesson[], isRequested: boolean): string {
  const totalCents = sumCharges(lessons);
  if (totalCents > 0) {
    return `${formatDollars(totalCents)} ${isRequested ? "held from balance" : "from balance"}`;
  }
  const hasLiveLesson = lessons.some((lesson) =>
    ["pending", "approved", "completed"].includes(lesson.status),
  );
  return hasLiveLesson ? "Free" : formatDollars(0);
}

export function cancelAllLabel(batch: CoachBatchDetail): string {
  const { lessonCount } = batch.cancelRemaining;
  if (lessonCount === 1) return "Cancel 1 lesson";
  return lessonCount === batch.lessons.length
    ? `Cancel all ${lessonCount} lessons`
    : `Cancel all ${lessonCount} upcoming lessons`;
}

// "4:00 to 4:30 PM", or "11:45 AM to 12:15 PM" when the range crosses noon.
export function formatTimeRange(startsAt: string, durationMinutes: number): string {
  const start = new Date(startsAt);
  const end = new Date(start.getTime() + durationMinutes * 60 * 1000);
  const startLabel = formatTime(start);
  const endLabel = formatTime(end);
  const startsInSameHalf = startLabel.slice(-2) === endLabel.slice(-2);
  return `${startsInSameHalf ? startLabel.slice(0, -3) : startLabel} to ${endLabel}`;
}

export function formatShortDate(iso: string): string {
  return formatInLosAngeles(iso, { weekday: "short", month: "short", day: "numeric" });
}

export function formatLongDate(iso: string): string {
  return formatInLosAngeles(iso, { weekday: "long", month: "short", day: "numeric" });
}

export function formatWeekday(iso: string): string {
  return formatInLosAngeles(iso, { weekday: "short" });
}

export function formatDayNumber(iso: string): string {
  return formatInLosAngeles(iso, { day: "numeric" });
}

export function formatDateTime(iso: string): string {
  return `${formatShortDate(iso)} · ${formatTime(new Date(iso))}`;
}

function formatTime(date: Date): string {
  // Newer ICU data puts a narrow no-break space before AM/PM.
  return formatInLosAngeles(date.toISOString(), {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).replace(/\u202f/g, " ");
}

function formatInLosAngeles(iso: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: LA_TIME_ZONE, ...options }).format(
    new Date(iso),
  );
}
