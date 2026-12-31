import { asc, inArray, sql } from "drizzle-orm";
import {
  todayLA,
  type Course,
  type CutLookup,
  type CutLookupKey,
  type ResolvedSet,
  type Sex,
  type SwimStroke,
} from "@swim-app/shared";

import { db } from "../db/client";
import {
  standardCuts,
  standardSetAgeGroups,
  standardSetLevels,
  standardSets,
} from "../db/schema";

function makeCutKey(key: CutLookupKey): string {
  return `${key.ageGroupId}|${key.eventDistance}|${key.eventStroke}|${key.course}|${key.sex}|${key.levelId}`;
}

export function makeEventKey(
  ageGroupId: string,
  distance: number,
  stroke: SwimStroke,
  course: Course,
  sex: Sex,
): string {
  return `${ageGroupId}|${distance}|${stroke}|${course}|${sex}`;
}

// The stored time standards that are valid today, or exactly the sets asked
// for (a past meet's set may have expired since).
export async function loadStandards(onlySetIds?: readonly string[]) {
  const today = todayLA();
  const setRows = await db
    .select({
      id: standardSets.id,
      key: standardSets.key,
      name: standardSets.name,
      kind: standardSets.kind,
      validFrom: standardSets.validFrom,
      validTo: standardSets.validTo,
    })
    .from(standardSets)
    .where(
      onlySetIds === undefined
        ? sql`${today} between ${standardSets.validFrom} and ${standardSets.validTo}`
        : inArray(standardSets.id, [...onlySetIds]),
    )
    .orderBy(asc(standardSets.name));

  const setIds = setRows.map((row) => row.id);
  const [levelRows, ageGroupRows, cutRows] =
    setIds.length === 0
      ? [[], [], []]
      : await Promise.all([
          db
            .select({
              id: standardSetLevels.id,
              standardSetId: standardSetLevels.standardSetId,
              name: standardSetLevels.name,
              displayOrder: standardSetLevels.displayOrder,
            })
            .from(standardSetLevels)
            .where(inArray(standardSetLevels.standardSetId, setIds))
            .orderBy(asc(standardSetLevels.displayOrder)),
          db
            .select({
              id: standardSetAgeGroups.id,
              standardSetId: standardSetAgeGroups.standardSetId,
              key: standardSetAgeGroups.key,
              label: standardSetAgeGroups.label,
              minAge: standardSetAgeGroups.minAge,
              maxAge: standardSetAgeGroups.maxAge,
              displayOrder: standardSetAgeGroups.displayOrder,
            })
            .from(standardSetAgeGroups)
            .where(inArray(standardSetAgeGroups.standardSetId, setIds))
            .orderBy(asc(standardSetAgeGroups.displayOrder)),
          db
            .select({
              standardSetId: standardCuts.standardSetId,
              levelId: standardCuts.standardLevelId,
              ageGroupId: standardCuts.ageGroupId,
              eventDistance: standardCuts.eventDistance,
              eventStroke: standardCuts.eventStroke,
              course: standardCuts.course,
              sex: standardCuts.sex,
              cutTimeHundredths: standardCuts.cutTimeHundredths,
            })
            .from(standardCuts)
            .where(inArray(standardCuts.standardSetId, setIds)),
        ]);

  const resolvedSets: ResolvedSet[] = setRows.map((set) => ({
    id: set.id,
    key: set.key,
    kind: set.kind,
    levels: levelRows
      .filter((level) => level.standardSetId === set.id)
      .map((level) => ({ id: level.id, name: level.name, displayOrder: level.displayOrder })),
    ageGroups: ageGroupRows
      .filter((group) => group.standardSetId === set.id)
      .map((group) => ({
        id: group.id,
        key: group.key,
        label: group.label,
        minAge: group.minAge,
        maxAge: group.maxAge,
      })),
  }));

  const cutMapBySet = new Map<string, Map<string, number>>();
  const hasCutByEvent = new Map<string, Set<string>>();
  for (const setId of setIds) {
    cutMapBySet.set(setId, new Map());
    hasCutByEvent.set(setId, new Set());
  }
  for (const cut of cutRows) {
    cutMapBySet.get(cut.standardSetId)!.set(
      makeCutKey({
        ageGroupId: cut.ageGroupId,
        eventDistance: cut.eventDistance,
        eventStroke: cut.eventStroke,
        course: cut.course,
        sex: cut.sex,
        levelId: cut.levelId,
      }),
      cut.cutTimeHundredths,
    );
    hasCutByEvent
      .get(cut.standardSetId)!
      .add(makeEventKey(cut.ageGroupId, cut.eventDistance, cut.eventStroke, cut.course, cut.sex));
  }
  const cutsBySetLookup = new Map<string, CutLookup>();
  for (const [setId, cutMap] of cutMapBySet.entries()) {
    cutsBySetLookup.set(setId, { get: (key) => cutMap.get(makeCutKey(key)) });
  }

  return { setRows, resolvedSets, cutsBySetLookup, hasCutByEvent };
}
