import type { UpcomingLesson } from "@swim-app/shared";

import { addDays, mondayOf } from "@/lib/calendarDate";

export function lessonDateLA(startsAt: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(startsAt));
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

export function todayMondayLA(): string {
  return mondayOf(lessonDateLA(new Date().toISOString()));
}

export interface UpcomingGroup {
  key: string;
  label: string;
  lessons: UpcomingLesson[];
}

export interface UpcomingGroups {
  thisWeek: UpcomingGroup | null;
  nextWeek: UpcomingGroup | null;
  months: UpcomingGroup[];
}

// Group the parent upcoming list into the segments the redesigned page
// renders in order: This week, Next week, then one bucket per calendar
// month beyond that (labelled "January", "February 2027", etc.). Order
// within each bucket is preserved from the input (the API returns
// upcoming lessons sorted by starts_at ascending).
export function groupUpcoming(
  lessons: readonly UpcomingLesson[],
  todayMonday: string,
): UpcomingGroups {
  const nextMonday = addDays(todayMonday, 7);
  const weekAfter = addDays(todayMonday, 14);
  const thisWeek: UpcomingLesson[] = [];
  const nextWeek: UpcomingLesson[] = [];
  const monthBuckets = new Map<string, UpcomingLesson[]>();

  for (const lesson of lessons) {
    const date = lessonDateLA(lesson.startsAt);
    if (date >= todayMonday && date < nextMonday) {
      thisWeek.push(lesson);
    } else if (date >= nextMonday && date < weekAfter) {
      nextWeek.push(lesson);
    } else if (date >= weekAfter) {
      const monthKey = date.slice(0, 7); // YYYY-MM
      const bucket = monthBuckets.get(monthKey) ?? [];
      bucket.push(lesson);
      monthBuckets.set(monthKey, bucket);
    }
    // Lessons strictly before todayMonday are ignored here — the Past
    // tab is a separate list on its own API call.
  }

  const todayYear = Number(todayMonday.slice(0, 4));
  const months: UpcomingGroup[] = Array.from(monthBuckets.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([monthKey, bucketLessons]) => ({
      key: monthKey,
      label: monthLabel(monthKey, todayYear),
      lessons: bucketLessons,
    }));

  return {
    thisWeek: thisWeek.length > 0 ? { key: "this-week", label: "This week", lessons: thisWeek } : null,
    nextWeek: nextWeek.length > 0 ? { key: "next-week", label: "Next week", lessons: nextWeek } : null,
    months,
  };
}

// The Past tab, newest month first. The API already sorts newest lesson first,
// so each month's lessons are next to each other.
export function groupPastByMonth(lessons: readonly UpcomingLesson[]): UpcomingGroup[] {
  const groups: UpcomingGroup[] = [];
  for (const lesson of lessons) {
    const key = lessonDateLA(lesson.startsAt).slice(0, 7);
    const current = groups[groups.length - 1];
    if (current?.key === key) current.lessons.push(lesson);
    else groups.push({ key, label: monthLabel(key, null), lessons: [lesson] });
  }
  return groups;
}

// "January" when the month is in the same year as today; "January 2027"
// otherwise. Keeps near-term headings tight while disambiguating when
// the list runs past the year boundary.
function monthLabel(monthKey: string, todayYear: number | null): string {
  const [yearStr, monthStr] = monthKey.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const name = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "long",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
  return year === todayYear ? name : `${name} ${year}`;
}
