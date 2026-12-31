import {
  CourseSchema,
  SexSchema,
  swimmerAgeGroups,
  type Course,
  type Sex,
  type StandardsAdminSetSummary,
  type SwimmerAgeGroup,
} from "@swim-app/shared";

import type {
  FetchCoachStandardsGridResult,
  FetchCoachStandardsSetsResult,
} from "@/lib/api/coachStandards";

const DEFAULT_SET_KEY = "usa-swimming";

export interface CutsSelection {
  set: StandardsAdminSetSummary;
  ageGroup: SwimmerAgeGroup;
  course: Course;
  sex: Sex;
}

export interface CutsPanelProps {
  setsResult: FetchCoachStandardsSetsResult;
  // Null when there is no set to show.
  selection: CutsSelection | null;
  gridResult: FetchCoachStandardsGridResult | null;
}

// A set is published again every few years under the same key. Keeps one per
// key: the newest one valid today, or else the newest.
export function currentSets(
  sets: readonly StandardsAdminSetSummary[],
  todayIso: string,
): StandardsAdminSetSummary[] {
  const byKey = new Map<string, StandardsAdminSetSummary>();
  const isValid = (set: StandardsAdminSetSummary) =>
    set.validFrom <= todayIso && todayIso <= set.validTo;
  for (const set of sets) {
    const kept = byKey.get(set.key);
    const isBetter =
      kept === undefined ||
      (isValid(set) === isValid(kept)
        ? set.validFrom > kept.validFrom
        : isValid(set));
    if (isBetter) byKey.set(set.key, set);
  }
  return [...byKey.values()];
}

// What the URL asks for, with anything the set doesn't have swapped for a
// default. Null when there is no set to show.
export function resolveCutsSelection(
  sets: readonly StandardsAdminSetSummary[],
  wanted: {
    set?: string | undefined;
    ageGroup?: string | undefined;
    course?: string | undefined;
    sex?: string | undefined;
  },
): CutsSelection | null {
  const set =
    sets.find((option) => option.key === wanted.set) ??
    sets.find((option) => option.key === DEFAULT_SET_KEY) ??
    sets[0];
  if (!set) return null;

  const ageGroups = swimmerAgeGroups(set.ageGroups);
  const ageGroup =
    ageGroups.find((group) => group.key === wanted.ageGroup) ?? ageGroups[0];
  if (!ageGroup) return null;

  const course = CourseSchema.safeParse(wanted.course).data;
  const fallbackCourse = set.availableCourses.includes("scy")
    ? "scy"
    : set.availableCourses[0];
  return {
    set,
    ageGroup,
    course:
      course !== undefined && set.availableCourses.includes(course)
        ? course
        : (fallbackCourse ?? "scy"),
    sex: SexSchema.safeParse(wanted.sex).data ?? "female",
  };
}
