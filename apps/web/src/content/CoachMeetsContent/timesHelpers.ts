import type {
  Course,
  SwimStroke,
  TimesBoardAgeGroup,
  TimesBoardBest,
  TimesBoardNextCut,
} from "@swim-app/shared";

import {
  compareEvents,
  courseShort,
  eventKeyOf,
  eventName,
} from "@/lib/swimLabels";

export const ALL = "all";
export const ROWS_PER_PAGE = { desktop: 10, phone: 6 } as const;

const COURSE_ORDER: readonly Course[] = ["scy", "scm", "lcm"];

export interface SelectOption {
  value: string;
  label: string;
}

// What the coach picked. A pick that no longer has any times falls back.
export interface TimesFilters {
  ageGroup: string;
  course: string;
  event: string;
}

export interface ResolvedFilters extends TimesFilters {
  ageGroups: SelectOption[];
  courses: SelectOption[];
  events: SelectOption[];
}

export type ClosestRow = TimesBoardBest & { nextCut: TimesBoardNextCut };
export type RankedBest = TimesBoardBest & { rank: number };

function matchesName(best: TimesBoardBest, query: string): boolean {
  return `${best.firstName} ${best.lastName}`
    .toLowerCase()
    .includes(query.trim().toLowerCase());
}

function ageGroupOptions(
  bests: readonly TimesBoardBest[],
  ageGroups: readonly TimesBoardAgeGroup[],
): SelectOption[] {
  const present = new Set(bests.map((best) => best.ageGroup.key));
  return ageGroups
    .filter((group) => present.has(group.key))
    .map((group) => ({ value: group.key, label: group.label }));
}

function courseOptions(bests: readonly TimesBoardBest[]): SelectOption[] {
  const present = new Set(bests.map((best) => best.course));
  return COURSE_ORDER.filter((course) => present.has(course)).map((course) => ({
    value: course,
    label: courseShort(course),
  }));
}

function eventOptions(bests: readonly TimesBoardBest[]): SelectOption[] {
  const byKey = new Map<
    string,
    { eventDistance: number; eventStroke: SwimStroke }
  >(bests.map((best) => [eventKeyOf(best), best]));
  return [...byKey.values()].sort(compareEvents).map((event) => ({
    value: eventKeyOf(event),
    label: eventName(event),
  }));
}

function pick(
  wanted: string,
  options: readonly SelectOption[],
  fallback: string,
): string {
  return options.some((option) => option.value === wanted) ? wanted : fallback;
}

// The value most of the rows share; the first one listed wins a tie.
function mostCommon(
  options: readonly SelectOption[],
  values: readonly string[],
): string {
  const countOf = (option: SelectOption) =>
    values.filter((value) => value === option.value).length;
  return options.reduce<{ value: string; count: number }>(
    (leader, option) => {
      const count = countOf(option);
      return count > leader.count ? { value: option.value, count } : leader;
    },
    { value: options[0]?.value ?? "", count: 0 },
  ).value;
}

export function closestRows(bests: readonly TimesBoardBest[]): ClosestRow[] {
  return bests
    .filter((best): best is ClosestRow => best.nextCut !== null)
    .sort(
      (left, right) =>
        left.nextCut.secondsAway - right.nextCut.secondsAway ||
        left.lastName.localeCompare(right.lastName) ||
        left.firstName.localeCompare(right.firstName) ||
        compareEvents(left, right),
    );
}

// "Closest to a cut": every age group and event unless one is picked.
export function resolveClosestFilters(
  rows: readonly ClosestRow[],
  ageGroups: readonly TimesBoardAgeGroup[],
  wanted: TimesFilters,
): ResolvedFilters {
  const groupOptions = [
    { value: ALL, label: "All age groups" },
    ...ageGroupOptions(rows, ageGroups),
  ];
  const ageGroup = pick(wanted.ageGroup, groupOptions, ALL);
  const inGroup = rows.filter(
    (row) => ageGroup === ALL || row.ageGroup.key === ageGroup,
  );
  const courses = courseOptions(inGroup);
  const course = pick(wanted.course, courses, courses[0]?.value ?? "");
  const inCourse = inGroup.filter((row) => row.course === course);
  const events = [
    { value: ALL, label: "All events" },
    ...eventOptions(inCourse),
  ];
  return {
    ageGroup,
    course,
    event: pick(wanted.event, events, ALL),
    ageGroups: groupOptions,
    courses,
    events,
  };
}

// "Best times" always shows one group, course and event. It opens on the ones
// with the most swimmers.
export function resolveBestFilters(
  bests: readonly TimesBoardBest[],
  ageGroups: readonly TimesBoardAgeGroup[],
  wanted: TimesFilters,
): ResolvedFilters {
  const allCourses = courseOptions(bests);
  const preferredCourse = pick(
    wanted.course,
    allCourses,
    allCourses[0]?.value ?? "",
  );
  const groupOptions = ageGroupOptions(bests, ageGroups);
  const busiest = busiestList(
    bests.filter((best) => best.course === preferredCourse),
    groupOptions,
  );
  const ageGroup = pick(wanted.ageGroup, groupOptions, busiest);

  const inGroup = bests.filter((best) => best.ageGroup.key === ageGroup);
  const courses = courseOptions(inGroup);
  const course = pick(preferredCourse, courses, courses[0]?.value ?? "");

  const inCourse = inGroup.filter((best) => best.course === course);
  const events = eventOptions(inCourse);
  const event = pick(
    wanted.event,
    events,
    mostCommon(events, inCourse.map(eventKeyOf)),
  );
  return { ageGroup, course, event, ageGroups: groupOptions, courses, events };
}

// The age group with the longest single event list.
function busiestList(
  bests: readonly TimesBoardBest[],
  ageGroups: readonly SelectOption[],
): string {
  const longestList = (ageGroup: string): number => {
    const counts = new Map<string, number>();
    for (const best of bests) {
      if (best.ageGroup.key !== ageGroup) continue;
      const key = eventKeyOf(best);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Math.max(0, ...counts.values());
  };
  return ageGroups.reduce<{ value: string; length: number }>(
    (leader, group) => {
      const length = longestList(group.value);
      return length > leader.length ? { value: group.value, length } : leader;
    },
    { value: ageGroups[0]?.value ?? "", length: 0 },
  ).value;
}

export function filterRows<Row extends TimesBoardBest>(
  rows: readonly Row[],
  filters: TimesFilters,
): Row[] {
  return rows.filter(
    (row) =>
      (filters.ageGroup === ALL || row.ageGroup.key === filters.ageGroup) &&
      row.course === filters.course &&
      (filters.event === ALL || eventKeyOf(row) === filters.event),
  );
}

export function searchRows<Row extends TimesBoardBest>(
  rows: readonly Row[],
  query: string,
): Row[] {
  return rows.filter((row) => matchesName(row, query));
}

// Fastest first. Equal times share a rank and the next one skips ahead.
export function rankBests(bests: readonly TimesBoardBest[]): RankedBest[] {
  const sorted = [...bests].sort(
    (left, right) =>
      left.timeHundredths - right.timeHundredths ||
      left.lastName.localeCompare(right.lastName) ||
      left.firstName.localeCompare(right.firstName),
  );
  return sorted.map((best) => ({
    ...best,
    rank:
      sorted.findIndex(
        (other) => other.timeHundredths === best.timeHundredths,
      ) + 1,
  }));
}
