import type { UpcomingLesson } from "@swim-app/shared";

import { addDays } from "@/lib/calendarDate";

import { lessonDateLA } from "./weekGroups";

export interface NextLessonSelection {
  anchor: UpcomingLesson;
  chain: UpcomingLesson[];
  endsAt: Date;
  dayTag: string;
}

// Strict back-to-back: adjacent lessons in the sorted list that share the
// same LA calendar date, the same pool, the exact same swimmer-set, and
// where each next lesson's startsAt equals the previous lesson's endsAt
// (zero gap). This matches the "3 lessons back to back" case in the mock
// where a swimmer has three contiguous 30-min slots at the same pool.
export function pickNextLesson(
  lessons: readonly UpcomingLesson[],
  nowIso: string,
  todayStr: string,
): NextLessonSelection | null {
  const now = new Date(nowIso).getTime();
  // The parent /lessons endpoint already returns upcoming lessons sorted by
  // startsAt ascending, but tests and future callers may hand in an
  // unsorted list — sort defensively so the back-to-back chain walk below
  // always sees adjacent lessons in time order.
  const future = lessons
    .filter((lesson) => new Date(lesson.startsAt).getTime() >= now)
    .slice()
    .sort((left, right) => new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime());
  const anchor = future[0];
  if (!anchor) return null;

  const chain: UpcomingLesson[] = [anchor];
  let endsAt = lessonEndsAt(anchor);
  for (let index = 1; index < future.length; index += 1) {
    const next = future[index];
    const previous = chain[chain.length - 1];
    if (!next || !previous) break;
    if (!isBackToBack(previous, next)) break;
    chain.push(next);
    endsAt = lessonEndsAt(next);
  }

  return {
    anchor,
    chain,
    endsAt,
    dayTag: dayTagFor(lessonDateLA(anchor.startsAt), todayStr),
  };
}

export function lessonEndsAt(lesson: UpcomingLesson): Date {
  return new Date(new Date(lesson.startsAt).getTime() + lesson.durationMinutes * 60_000);
}

function isBackToBack(previous: UpcomingLesson, next: UpcomingLesson): boolean {
  if (lessonDateLA(previous.startsAt) !== lessonDateLA(next.startsAt)) return false;
  if (previous.locationId !== next.locationId) return false;
  if (!sameSwimmerSet(previous.swimmers, next.swimmers)) return false;
  return lessonEndsAt(previous).getTime() === new Date(next.startsAt).getTime();
}

function sameSwimmerSet(
  left: readonly { swimmerId: string }[],
  right: readonly { swimmerId: string }[],
): boolean {
  if (left.length !== right.length) return false;
  const leftIds = new Set(left.map((swimmer) => swimmer.swimmerId));
  for (const swimmer of right) {
    if (!leftIds.has(swimmer.swimmerId)) return false;
  }
  return true;
}

// "Today", "Tomorrow", or a short weekday like "Fri".
export function dayTagFor(dateStr: string, todayStr: string): string {
  if (dateStr === todayStr) return "Today";
  if (dateStr === addDays(todayStr, 1)) return "Tomorrow";
  const [year, month, day] = dateStr.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}
