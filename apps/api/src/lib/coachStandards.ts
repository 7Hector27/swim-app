import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type {
  Course,
  Sex,
  StandardsAdminCutCell,
  StandardsAdminGridQuery,
  StandardsAdminGridResponse,
  StandardsAdminGridRow,
  StandardsAdminSetSummary,
  StandardsAdminSetsResponse,
  StandardsByAgeGroupQuery,
  StandardsByAgeGroupResponse,
  StandardsByAgeGroupRow,
  StandardSetAgeGroupSummary,
  StandardSetLevelDetail,
  SwimStroke,
} from "@swim-app/shared";
import { formatSwimTime } from "@swim-app/shared";

import { db } from "../db/client";
import {
  standardCuts,
  standardSetAgeGroups,
  standardSetLevels,
  standardSets,
} from "../db/schema";

// User-facing stroke labels; identical to the one in parentProgress.ts but
// local to this file so the admin grid doesn't take a dep on another route.
const STROKE_LABEL: Record<SwimStroke, string> = {
  free: "Free",
  back: "Back",
  breast: "Breast",
  fly: "Fly",
  im: "IM",
};
const STROKE_ORDER: Record<SwimStroke, number> = {
  free: 0,
  back: 1,
  breast: 2,
  fly: 3,
  im: 4,
};

function formatEventLabel(distance: number, stroke: SwimStroke): string {
  return `${distance} ${STROKE_LABEL[stroke]}`;
}

function toCell(row: {
  id: string;
  levelId: string;
  levelName: string;
  cutTimeHundredths: number;
}): StandardsAdminCutCell {
  return {
    id: row.id,
    levelId: row.levelId,
    levelName: row.levelName,
    cutTimeHundredths: row.cutTimeHundredths,
    cutTimeString: formatSwimTime(row.cutTimeHundredths),
  };
}

// ── Sets listing ─────────────────────────────────────────────────────────────

// Lists standards sets with their levels, age groups, and the courses that
// have at least one cut row. `onDate` (YYYY-MM-DD) optionally filters to
// sets whose validity window contains that date — used by the new-meet
// picker. Called without `onDate` by the /coach/meets Cuts tab, which
// wants every set regardless of validity so coaches can pre-load upcoming
// seasons.
export async function listStandardsAdminSets(
  onDate?: string,
): Promise<StandardsAdminSetsResponse> {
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
      onDate !== undefined
        ? sql`${onDate} between ${standardSets.validFrom} and ${standardSets.validTo}`
        : undefined,
    )
    // Deterministic ordering: name first, then valid_from so two sets
    // sharing a display label (an amended set with overlapping validity)
    // come out oldest-first, then id as a final tie-breaker so the result
    // never depends on Postgres row order.
    .orderBy(asc(standardSets.name), asc(standardSets.validFrom), asc(standardSets.id));

  if (setRows.length === 0) return { sets: [] };

  const setIds = setRows.map((row) => row.id);
  const [levelRows, ageGroupRows, courseRows] = await Promise.all([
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
      .selectDistinct({
        standardSetId: standardCuts.standardSetId,
        course: standardCuts.course,
      })
      .from(standardCuts)
      .where(inArray(standardCuts.standardSetId, setIds)),
  ]);

  const levelsBySet = new Map<string, StandardSetLevelDetail[]>();
  for (const row of levelRows) {
    const list = levelsBySet.get(row.standardSetId) ?? [];
    list.push({ id: row.id, name: row.name, displayOrder: row.displayOrder });
    levelsBySet.set(row.standardSetId, list);
  }

  const ageGroupsBySet = new Map<string, StandardSetAgeGroupSummary[]>();
  for (const row of ageGroupRows) {
    const list = ageGroupsBySet.get(row.standardSetId) ?? [];
    list.push({
      id: row.id,
      key: row.key,
      label: row.label,
      minAge: row.minAge,
      maxAge: row.maxAge,
      displayOrder: row.displayOrder,
    });
    ageGroupsBySet.set(row.standardSetId, list);
  }

  const coursesBySet = new Map<string, Course[]>();
  for (const row of courseRows) {
    const list = coursesBySet.get(row.standardSetId) ?? [];
    list.push(row.course);
    coursesBySet.set(row.standardSetId, list);
  }

  const sets: StandardsAdminSetSummary[] = setRows.map((row) => ({
    id: row.id,
    key: row.key,
    name: row.name,
    kind: row.kind,
    validFrom: row.validFrom,
    validTo: row.validTo,
    availableCourses: (coursesBySet.get(row.id) ?? []).sort(),
    ageGroups: ageGroupsBySet.get(row.id) ?? [],
    levels: levelsBySet.get(row.id) ?? [],
  }));

  return { sets };
}

// ── Grid for a (set, course, age group, sex) ─────────────────────────────────

export async function getStandardsAdminGrid(
  query: StandardsAdminGridQuery,
): Promise<StandardsAdminGridResponse | null> {
  const setRow = await db
    .select({
      id: standardSets.id,
      key: standardSets.key,
      name: standardSets.name,
      kind: standardSets.kind,
      validFrom: standardSets.validFrom,
      validTo: standardSets.validTo,
    })
    .from(standardSets)
    .where(eq(standardSets.id, query.setId))
    .limit(1);
  const set = setRow[0];
  if (!set) return null;

  const [levelRows, ageGroupRows] = await Promise.all([
    db
      .select({
        id: standardSetLevels.id,
        name: standardSetLevels.name,
        displayOrder: standardSetLevels.displayOrder,
      })
      .from(standardSetLevels)
      .where(eq(standardSetLevels.standardSetId, set.id))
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
      .where(eq(standardSetAgeGroups.standardSetId, set.id))
      .orderBy(asc(standardSetAgeGroups.displayOrder)),
  ]);

  const ageGroup = ageGroupRows.find((row) => row.id === query.ageGroupId);
  if (!ageGroup) return null;

  const cutRows = await db
    .select({
      id: standardCuts.id,
      levelId: standardCuts.standardLevelId,
      levelName: standardSetLevels.name,
      levelOrder: standardSetLevels.displayOrder,
      eventDistance: standardCuts.eventDistance,
      eventStroke: standardCuts.eventStroke,
      cutTimeHundredths: standardCuts.cutTimeHundredths,
    })
    .from(standardCuts)
    .innerJoin(standardSetLevels, eq(standardSetLevels.id, standardCuts.standardLevelId))
    .where(
      and(
        eq(standardCuts.standardSetId, set.id),
        eq(standardCuts.ageGroupId, ageGroup.id),
        eq(standardCuts.course, query.course),
        eq(standardCuts.sex, query.sex),
      ),
    );

  // Group by event; sort events by (stroke order, distance).
  type Key = string;
  const makeKey = (distance: number, stroke: SwimStroke): Key => `${stroke}:${distance}`;
  const byEvent = new Map<Key, StandardsAdminGridRow>();
  for (const row of cutRows) {
    const key = makeKey(row.eventDistance, row.eventStroke);
    const existing = byEvent.get(key);
    const cell = toCell({
      id: row.id,
      levelId: row.levelId,
      levelName: row.levelName,
      cutTimeHundredths: row.cutTimeHundredths,
    });
    if (existing) {
      existing.cellsByLevelId[row.levelId] = cell;
    } else {
      byEvent.set(key, {
        eventDistance: row.eventDistance,
        eventStroke: row.eventStroke,
        eventLabel: formatEventLabel(row.eventDistance, row.eventStroke),
        cellsByLevelId: { [row.levelId]: cell },
      });
    }
  }

  const rows = [...byEvent.values()].sort((a, b) => {
    const strokeDiff = STROKE_ORDER[a.eventStroke] - STROKE_ORDER[b.eventStroke];
    if (strokeDiff !== 0) return strokeDiff;
    return a.eventDistance - b.eventDistance;
  });

  // Distinct courses for the set-summary echo. Cheap: the UI mainly uses
  // the list-sets endpoint for this, but the grid response is self-contained
  // so a direct-link / refresh renders without a second fetch.
  const courseRows = await db
    .selectDistinct({ course: standardCuts.course })
    .from(standardCuts)
    .where(eq(standardCuts.standardSetId, set.id));

  const setSummary: StandardsAdminSetSummary = {
    id: set.id,
    key: set.key,
    name: set.name,
    kind: set.kind,
    validFrom: set.validFrom,
    validTo: set.validTo,
    availableCourses: courseRows.map((row) => row.course).sort(),
    ageGroups: ageGroupRows.map((row) => ({
      id: row.id,
      key: row.key,
      label: row.label,
      minAge: row.minAge,
      maxAge: row.maxAge,
      displayOrder: row.displayOrder,
    })),
    levels: levelRows,
  };

  return {
    set: setSummary,
    ageGroup: {
      id: ageGroup.id,
      key: ageGroup.key,
      label: ageGroup.label,
      minAge: ageGroup.minAge,
      maxAge: ageGroup.maxAge,
      displayOrder: ageGroup.displayOrder,
    },
    course: query.course,
    sex: query.sex,
    levels: levelRows,
    rows,
  };
}

// ── Every age group of a qualifying set ──────────────────────────────────────

// Null when the set doesn't exist or isn't a qualifying set. Those have one
// level, so each event has one time per age group.
export async function getStandardsByAgeGroup(
  query: StandardsByAgeGroupQuery,
): Promise<StandardsByAgeGroupResponse | null> {
  const [set] = await db
    .select({ kind: standardSets.kind })
    .from(standardSets)
    .where(eq(standardSets.id, query.setId))
    .limit(1);
  if (set?.kind !== "qualifying") return null;

  const [ageGroups, cuts] = await Promise.all([
    db
      .select({
        id: standardSetAgeGroups.id,
        key: standardSetAgeGroups.key,
        label: standardSetAgeGroups.label,
        minAge: standardSetAgeGroups.minAge,
        maxAge: standardSetAgeGroups.maxAge,
        displayOrder: standardSetAgeGroups.displayOrder,
      })
      .from(standardSetAgeGroups)
      .where(eq(standardSetAgeGroups.standardSetId, query.setId))
      .orderBy(asc(standardSetAgeGroups.displayOrder)),
    db
      .select({
        ageGroupId: standardCuts.ageGroupId,
        sex: standardCuts.sex,
        eventDistance: standardCuts.eventDistance,
        eventStroke: standardCuts.eventStroke,
        cutTimeHundredths: standardCuts.cutTimeHundredths,
      })
      .from(standardCuts)
      .where(
        and(
          eq(standardCuts.standardSetId, query.setId),
          eq(standardCuts.course, query.course),
        ),
      ),
  ]);

  function rowsFor(sex: Sex): StandardsByAgeGroupRow[] {
    const byEvent = new Map<string, StandardsByAgeGroupRow>();
    for (const cut of cuts) {
      if (cut.sex !== sex) continue;
      const eventLabel = formatEventLabel(cut.eventDistance, cut.eventStroke);
      const row = byEvent.get(eventLabel) ?? {
        eventDistance: cut.eventDistance,
        eventStroke: cut.eventStroke,
        eventLabel,
        cutTimeByAgeGroupId: {},
      };
      row.cutTimeByAgeGroupId[cut.ageGroupId] = formatSwimTime(
        cut.cutTimeHundredths,
      );
      byEvent.set(eventLabel, row);
    }
    // Shortest events first, so the youngest age groups fill the top rows.
    return [...byEvent.values()].sort(
      (left, right) =>
        left.eventDistance - right.eventDistance ||
        STROKE_ORDER[left.eventStroke] - STROKE_ORDER[right.eventStroke],
    );
  }

  return {
    course: query.course,
    ageGroups,
    rows: { female: rowsFor("female"), male: rowsFor("male") },
  };
}
