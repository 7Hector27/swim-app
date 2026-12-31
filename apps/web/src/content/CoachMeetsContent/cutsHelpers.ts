import {
  CourseSchema,
  SexSchema,
  swimmerAgeGroups,
  type Course,
  type Sex,
  type StandardsAdminGridResponse,
  type StandardsAdminSetSummary,
  type StandardsByAgeGroupResponse,
  type SwimmerAgeGroup,
} from "@swim-app/shared";

import type {
  FetchCoachStandardsByAgeGroupResult,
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

// A levels set shows one age group at a time. A qualifying set has one time per
// event, so it shows every age group at once.
export type CutsResult =
  | { kind: "levels"; result: FetchCoachStandardsGridResult }
  | { kind: "qualifying"; result: FetchCoachStandardsByAgeGroupResult };

export interface CutsPanelProps {
  setsResult: FetchCoachStandardsSetsResult;
  // Null when there is no set to show.
  shown: { selection: CutsSelection; cuts: CutsResult } | null;
}

// What the cuts table and the phone tiles both draw.
export interface CutsGrid {
  columns: { id: string; label: string; isFastest: boolean }[];
  // A column with no time is left blank in the table and out of the tiles.
  rows: { label: string; note: string; timeByColumnId: Record<string, string> }[];
}

export function levelsCutsGrid(grid: StandardsAdminGridResponse): CutsGrid {
  const fastest = grid.levels.at(-1);
  return {
    columns: grid.levels.map((level) => ({
      id: level.id,
      label: level.name,
      isFastest: level.id === fastest?.id,
    })),
    rows: grid.rows.map((row) => ({
      label: row.eventLabel,
      note: grid.course === "scy" ? "Yards" : "Meters",
      timeByColumnId: Object.fromEntries(
        grid.levels.map((level) => [
          level.id,
          row.cellsByLevelId[level.id]?.cutTimeString ?? "No cut",
        ]),
      ),
    })),
  };
}

export function ageGroupCutsGrid(
  cuts: StandardsByAgeGroupResponse,
  sex: Sex,
): CutsGrid {
  return {
    columns: cuts.ageGroups.map((group) => ({
      id: group.id,
      label: group.label,
      isFastest: false,
    })),
    rows: cuts.rows[sex].map((row) => {
      const count = Object.keys(row.cutTimeByAgeGroupId).length;
      return {
        label: row.eventLabel,
        note: `${count} age ${count === 1 ? "group" : "groups"}`,
        timeByColumnId: row.cutTimeByAgeGroupId,
      };
    }),
  };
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
