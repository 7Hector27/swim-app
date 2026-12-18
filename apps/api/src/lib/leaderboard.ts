import { and, eq, gte, inArray, isNotNull, lte, min } from "drizzle-orm";
import { db } from "../db/client";
import {
  meetSwims,
  standardCuts,
  standardSetAgeGroups,
  standardSetLevels,
  standardSets,
} from "../db/schema";
import { calculateAge, type AgeGroup, type LeaderboardQuery, type MotivationalStandardName } from "@swim-app/shared";

export type RawSwimmer = {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  sex: "female" | "male";
};

export type RawPb = {
  swimmerId: string;
  eventDistance: number;
  eventStroke: "free" | "back" | "breast" | "fly" | "im";
  course: "scy" | "scm" | "lcm";
  timeHundredths: number;
};

export type RawStandard = {
  standardName: MotivationalStandardName;
  eventDistance: number;
  eventStroke: "free" | "back" | "breast" | "fly" | "im";
  course: "scy" | "scm" | "lcm";
  sex: "female" | "male";
  ageGroup: string;
  cutTimeHundredths: number;
};

export const STANDARD_ORDER: Record<MotivationalStandardName, number> = {
  B: 1,
  BB: 2,
  A: 3,
  AA: 4,
  AAA: 5,
  AAAA: 6,
};

export async function fetchPbs(swimmerIds: string[]): Promise<RawPb[]> {
  if (swimmerIds.length === 0) return [];
  return db
    .select({
      swimmerId: meetSwims.swimmerId,
      eventDistance: meetSwims.eventDistance,
      eventStroke: meetSwims.eventStroke,
      course: meetSwims.course,
      timeHundredths: min(meetSwims.timeHundredths).as("time_hundredths"),
    })
    .from(meetSwims)
    .where(
      and(
        eq(meetSwims.swimType, "meet"),
        eq(meetSwims.isDq, false),
        isNotNull(meetSwims.timeHundredths),
        inArray(meetSwims.swimmerId, swimmerIds),
      ),
    )
    .groupBy(meetSwims.swimmerId, meetSwims.eventDistance, meetSwims.eventStroke, meetSwims.course) as Promise<RawPb[]>;
}

export function applyFilters<
  T extends { ageGroup: AgeGroup; sex: string; eventDistance: number; eventStroke: string; course: string },
>(rows: T[], query: LeaderboardQuery): T[] {
  return rows.filter((row) => {
    if (query.ageGroup && row.ageGroup !== query.ageGroup) return false;
    if (query.sex && row.sex !== query.sex) return false;
    if (query.eventDistance && row.eventDistance !== query.eventDistance) return false;
    if (query.eventStroke && row.eventStroke !== query.eventStroke) return false;
    if (query.course && row.course !== query.course) return false;
    return true;
  });
}

// Rank within each (sex, ageGroup, eventDistance, eventStroke, course) partition.
// Ties on time share a rank (1,1,3 not 1,1,2).
export function assignRanks<
  T extends {
    sex: string;
    ageGroup: string;
    eventDistance: number;
    eventStroke: string;
    course: string;
    timeHundredths: number;
  },
>(rows: T[]): (T & { rank: number })[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = `${row.sex}|${row.ageGroup}|${row.eventDistance}|${row.eventStroke}|${row.course}`;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  const result: (T & { rank: number })[] = [];
  for (const group of groups.values()) {
    const sorted = [...group].sort((a, b) => a.timeHundredths - b.timeHundredths);
    let rank = 1;
    for (let index = 0; index < sorted.length; index++) {
      const row = sorted[index]!;
      if (index > 0 && row.timeHundredths !== sorted[index - 1]!.timeHundredths) {
        rank = index + 1;
      }
      result.push({ ...row, rank });
    }
  }
  return result;
}

// Rank within each partition. If any row in the partition carries a
// standard, sort by standard (highest first) then fastest time; otherwise
// plain time ranking. Nullable standards participate as the "no standard"
// floor — a row with null is ranked below every row with a standard, then
// among null rows by time. Ties share a rank.
export function assignMasterRanks<
  T extends {
    sex: string;
    ageGroup: string;
    eventDistance: number;
    eventStroke: string;
    course: string;
    timeHundredths: number;
    standard: MotivationalStandardName | null;
  },
>(rows: T[]): (T & { rank: number })[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = `${row.sex}|${row.ageGroup}|${row.eventDistance}|${row.eventStroke}|${row.course}`;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  const result: (T & { rank: number })[] = [];
  for (const group of groups.values()) {
    const hasAnyStandard = group.some((row) => row.standard !== null);
    const sorted = [...group].sort((a, b) => {
      if (hasAnyStandard) {
        const rankA = a.standard === null ? 0 : STANDARD_ORDER[a.standard];
        const rankB = b.standard === null ? 0 : STANDARD_ORDER[b.standard];
        const diff = rankB - rankA;
        if (diff !== 0) return diff;
      }
      return a.timeHundredths - b.timeHundredths;
    });
    let rank = 1;
    for (let index = 0; index < sorted.length; index++) {
      const row = sorted[index]!;
      if (index > 0) {
        const prev = sorted[index - 1]!;
        const keyA = `${row.standard ?? ""}|${row.timeHundredths}`;
        const keyB = `${prev.standard ?? ""}|${prev.timeHundredths}`;
        if (keyA !== keyB) rank = index + 1;
      }
      result.push({ ...row, rank });
    }
  }
  return result;
}

// Drop event lists (same sex, age group, event, stroke, course) that have
// fewer than `minCount` swimmers. Operates before `applyFilters` on public
// endpoints so query-filtered views can't accidentally reveal a small group.
export function filterByEventListThreshold<
  T extends {
    sex: string;
    ageGroup: string;
    eventDistance: number;
    eventStroke: string;
    course: string;
  },
>(rows: T[], minCount: number): T[] {
  if (minCount <= 1) return rows;
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = `${row.sex}|${row.ageGroup}|${row.eventDistance}|${row.eventStroke}|${row.course}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return rows.filter((row) => {
    const key = `${row.sex}|${row.ageGroup}|${row.eventDistance}|${row.eventStroke}|${row.course}`;
    return (counts.get(key) ?? 0) >= minCount;
  });
}

// A resolved age group from standard_set_age_groups, used to match swimmers
// to cuts within a specific standard set. Age bounds are inclusive and null
// means no limit on that side.
export type StandardAgeGroup = {
  id: string;
  key: string;
  minAge: number | null;
  maxAge: number | null;
};

// Loads the currently-valid cuts for a standard set (by key) with each cut
// joined to its level, age group, and the set's validity window. One query;
// the caller derives the distinct age-group list from the result. If no set
// row's validity window contains `today`, both lists are empty.
export async function loadStandardsForSet(
  setKey: string,
  today: string,
): Promise<{ ageGroups: StandardAgeGroup[]; standards: RawStandard[] }> {
  const cutRows = await db
    .select({
      levelName: standardSetLevels.name,
      ageGroupId: standardSetAgeGroups.id,
      ageGroupKey: standardSetAgeGroups.key,
      ageGroupMinAge: standardSetAgeGroups.minAge,
      ageGroupMaxAge: standardSetAgeGroups.maxAge,
      eventDistance: standardCuts.eventDistance,
      eventStroke: standardCuts.eventStroke,
      course: standardCuts.course,
      sex: standardCuts.sex,
      cutTimeHundredths: standardCuts.cutTimeHundredths,
    })
    .from(standardCuts)
    .innerJoin(standardSets, eq(standardSets.id, standardCuts.standardSetId))
    .innerJoin(standardSetLevels, eq(standardSetLevels.id, standardCuts.standardLevelId))
    .innerJoin(standardSetAgeGroups, eq(standardSetAgeGroups.id, standardCuts.ageGroupId))
    .where(
      and(
        eq(standardSets.key, setKey),
        lte(standardSets.validFrom, today),
        gte(standardSets.validTo, today),
      ),
    );

  const ageGroupById = new Map<string, StandardAgeGroup>();
  for (const row of cutRows) {
    if (!ageGroupById.has(row.ageGroupId)) {
      ageGroupById.set(row.ageGroupId, {
        id: row.ageGroupId,
        key: row.ageGroupKey,
        minAge: row.ageGroupMinAge,
        maxAge: row.ageGroupMaxAge,
      });
    }
  }
  const standards: RawStandard[] = cutRows.map((row) => ({
    // Level names in the usa-swimming set are B/BB/A/AA/AAA/AAAA by design;
    // the cast is sound for any levels set reusing those tier names.
    standardName: row.levelName as MotivationalStandardName,
    eventDistance: row.eventDistance,
    eventStroke: row.eventStroke,
    course: row.course,
    sex: row.sex,
    ageGroup: row.ageGroupKey,
    cutTimeHundredths: row.cutTimeHundredths,
  }));
  return { ageGroups: Array.from(ageGroupById.values()), standards };
}

// Picks the age group whose (minAge, maxAge) brackets contain the swimmer's
// age on `onDate`. Returns null if the swimmer falls outside every bracket.
export function ageGroupKeyFor(
  birthDate: string,
  onDate: string,
  ageGroups: StandardAgeGroup[],
): string | null {
  const age = calculateAge(birthDate, onDate);
  for (const group of ageGroups) {
    if (group.minAge !== null && age < group.minAge) continue;
    if (group.maxAge !== null && age > group.maxAge) continue;
    return group.key;
  }
  return null;
}

// Returns the highest motivational standard whose cut time the PB meets,
// or null if no standard applies. The `ageGroup` argument is a string so
// callers can pass either the legacy AgeGroup enum (ISL/club boards) or a
// per-set age-group key (Master board driven by standard_cuts).
export function highestStandard(
  pb: RawPb,
  sex: "female" | "male",
  ageGroup: AgeGroup | string,
  allStandards: RawStandard[],
): MotivationalStandardName | null {
  let best: MotivationalStandardName | null = null;
  for (const standard of allStandards) {
    if (
      standard.eventDistance === pb.eventDistance &&
      standard.eventStroke === pb.eventStroke &&
      standard.course === pb.course &&
      standard.sex === sex &&
      standard.ageGroup === ageGroup &&
      pb.timeHundredths <= standard.cutTimeHundredths
    ) {
      if (best === null || STANDARD_ORDER[standard.standardName] > STANDARD_ORDER[best]) {
        best = standard.standardName;
      }
    }
  }
  return best;
}
