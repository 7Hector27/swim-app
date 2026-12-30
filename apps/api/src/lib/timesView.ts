import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import {
  ageGroupForSwimmer,
  agingUpSoon,
  cutsForLevelsSet,
  cutsForQualifyingSet,
  focusEventsForSwimmer,
  todayLA,
  type Course,
  type CutLookup,
  type CutLookupKey,
  type ResolvedSet,
  type Sex,
  type StandardAgeGroup,
  type SwimStroke,
  type TimesViewCourseBlock,
  type TimesViewCutLine,
  type TimesViewEventCard,
  type TimesViewEventSetChip,
  type TimesViewFocusEvent,
  type TimesViewHistoryRow,
  type TimesViewResponse,
  type TimesViewSetSummary,
} from "@swim-app/shared";

import { db } from "../db/client";
import {
  meetSwims,
  meets,
  standardCuts,
  standardSetAgeGroups,
  standardSetLevels,
  standardSets,
} from "../db/schema";
import { formatSwimTime } from "./swimTime";

// Event + course sort orders. Matches the mock's flow (shortest distance
// first, then free → back → breast → fly → IM) and the course-toggle
// default preference (SCY > SCM > LCM).
const STROKE_SORT: Record<SwimStroke, number> = {
  free: 0,
  back: 1,
  breast: 2,
  fly: 3,
  im: 4,
};

const COURSE_SORT: Record<Course, number> = { scy: 0, scm: 1, lcm: 2 };

function sexAgeGroupLabel(sex: Sex, ageGroupLabel: string): string {
  return `${sex === "female" ? "Girls" : "Boys"} ${ageGroupLabel}`;
}

export interface TimesViewSwimmer {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  sex: Sex;
}

// Shared computation behind both coach (`/coach/swimmers/:id/times-view`)
// and parent (`/swimmers/:id/times-view`) endpoints. The caller already
// resolved the swimmer identity and authorization; this helper only
// reads reference data (standards + swims) and runs the cut logic.
// birthDate is used inside here to resolve age groups / aging-up but is
// never placed on the response object — only labels leave this function.
export async function computeTimesView(swimmer: TimesViewSwimmer): Promise<TimesViewResponse> {
  const { id: swimmerId, birthDate, sex, firstName, lastName } = swimmer;
  const today = todayLA();

  const swimRows = await db
    .select({
      id: meetSwims.id,
      meetId: meetSwims.meetId,
      meetName: meets.name,
      eventDistance: meetSwims.eventDistance,
      eventStroke: meetSwims.eventStroke,
      course: meetSwims.course,
      timeHundredths: meetSwims.timeHundredths,
      isDq: meetSwims.isDq,
      swumOn: meetSwims.swumOn,
    })
    .from(meetSwims)
    .leftJoin(meets, eq(meets.id, meetSwims.meetId))
    .where(and(eq(meetSwims.swimmerId, swimmerId), eq(meetSwims.swimType, "meet")))
    .orderBy(desc(meetSwims.swumOn), desc(meetSwims.createdAt));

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
    .where(sql`${today} between ${standardSets.validFrom} and ${standardSets.validTo}`)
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
  const resolvedSetById = new Map(resolvedSets.map((set) => [set.id, set]));

  const makeCutKey = (key: CutLookupKey): string =>
    `${key.ageGroupId}|${key.eventDistance}|${key.eventStroke}|${key.course}|${key.sex}|${key.levelId}`;
  const cutMapBySet = new Map<string, Map<string, number>>();
  const hasCutByEvent = new Map<string, Set<string>>();
  const makeEventKey = (
    ageGroupId: string,
    distance: number,
    stroke: SwimStroke,
    course: Course,
    s: Sex,
  ): string => `${ageGroupId}|${distance}|${stroke}|${course}|${s}`;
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

  const primaryLevelsSet = resolvedSets.find((set) => set.kind === "levels") ?? null;
  const ageTodayGroup =
    primaryLevelsSet !== null ? ageGroupForSwimmer(birthDate, today, primaryLevelsSet) : null;
  const ageTodayLabel = ageTodayGroup?.label ?? null;

  const perSetContext = new Map<
    string,
    { ageGroupToday: StandardAgeGroup | null; agingUp: TimesViewSetSummary["agingUp"] }
  >();
  for (const set of resolvedSets) {
    const ageGroupToday = ageGroupForSwimmer(birthDate, today, set);
    const aging = agingUpSoon({ swimmers: [{ id: swimmerId, birthDate }], set, today });
    const entry = aging[0] ?? null;
    perSetContext.set(set.id, {
      ageGroupToday,
      agingUp:
        entry !== null
          ? { nextAgeGroupLabel: sexAgeGroupLabel(sex, entry.next.label), birthday: entry.birthday }
          : null,
    });
  }

  type SwimRow = (typeof swimRows)[number];
  const byCourse = new Map<Course, SwimRow[]>();
  for (const row of swimRows) {
    let bucket = byCourse.get(row.course);
    if (!bucket) {
      bucket = [];
      byCourse.set(row.course, bucket);
    }
    bucket.push(row);
  }

  const courseCounts: Array<{ course: Course; count: number }> = (
    ["scy", "scm", "lcm"] as const
  ).map((course) => ({
    course,
    count: (byCourse.get(course) ?? []).filter((swim) => !swim.isDq).length,
  }));
  courseCounts.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return COURSE_SORT[a.course] - COURSE_SORT[b.course];
  });
  const defaultCourse: Course = courseCounts[0]?.course ?? "scy";

  const setNameById = new Map(setRows.map((row) => [row.id, row.name]));
  const setRowById = new Map(setRows.map((row) => [row.id, row]));
  const courses: TimesViewCourseBlock[] = [];

  for (const [course, rows] of byCourse.entries()) {
    const byEvent = new Map<string, SwimRow[]>();
    for (const row of rows) {
      const key = `${row.eventDistance}|${row.eventStroke}`;
      let bucket = byEvent.get(key);
      if (!bucket) {
        bucket = [];
        byEvent.set(key, bucket);
      }
      bucket.push(row);
    }

    const pbsByEvent: Array<{
      eventDistance: number;
      eventStroke: SwimStroke;
      course: Course;
      pbHundredths: number;
    }> = [];
    const events: TimesViewEventCard[] = [];

    for (const [, eventRows] of byEvent.entries()) {
      const representativeRow = eventRows[0]!;
      const eventDistance = representativeRow.eventDistance;
      const eventStroke = representativeRow.eventStroke;

      const nonDqRows = eventRows.filter(
        (row): row is SwimRow & { timeHundredths: number } =>
          !row.isDq && row.timeHundredths !== null,
      );
      const pbRow =
        nonDqRows.length === 0
          ? null
          : nonDqRows.reduce((best, row) =>
              row.timeHundredths < best.timeHundredths ? row : best,
            );
      const pbHundredths = pbRow?.timeHundredths ?? null;

      if (pbHundredths !== null) {
        pbsByEvent.push({ eventDistance, eventStroke, course, pbHundredths });
      }

      const perSet: TimesViewEventSetChip[] = [];
      if (pbHundredths !== null) {
        for (const set of resolvedSets) {
          const ctx = perSetContext.get(set.id);
          const ageGroupToday = ctx?.ageGroupToday ?? null;
          if (ageGroupToday === null) continue;
          const lookup = cutsBySetLookup.get(set.id);
          if (!lookup) continue;

          const chip: TimesViewEventSetChip = {
            setId: set.id,
            setKind: set.kind,
            hasCut: hasCutByEvent
              .get(set.id)!
              .has(makeEventKey(ageGroupToday.id, eventDistance, eventStroke, course, sex)),
            reachedLevelName: null,
            nextLevelName: null,
            nextLevelCutHundredths: null,
            nextLevelCutString: null,
            previousLevelCutHundredths: null,
            previousLevelCutString: null,
            secondsAwayToNext: null,
            progressPercent: null,
            qualifiedLevelName: null,
            qualifiedCutHundredths: null,
            qualifiedCutString: null,
            secondsAwayToQualify: null,
            ladder: [],
            chartCutLines: [],
          };

          if (chip.hasCut) {
            const common = {
              pbHundredths,
              ageGroup: ageGroupToday,
              eventDistance,
              eventStroke,
              course,
              sex,
              set,
              cuts: lookup,
            };
            chip.ladder = set.levels.flatMap((level): TimesViewCutLine[] => {
              const cutHundredths = lookup.get({
                ageGroupId: ageGroupToday.id,
                eventDistance,
                eventStroke,
                course,
                sex,
                levelId: level.id,
              });
              return cutHundredths === undefined
                ? []
                : [
                    {
                      levelName: level.name,
                      cutHundredths,
                      cutString: formatSwimTime(cutHundredths),
                    },
                  ];
            });
            if (set.kind === "levels") {
              const result = cutsForLevelsSet(common);
              chip.reachedLevelName = result.reached?.name ?? null;
              if (result.next !== null) {
                chip.nextLevelName = result.next.level.name;
                chip.nextLevelCutHundredths = result.next.cutHundredths;
                chip.nextLevelCutString = formatSwimTime(result.next.cutHundredths);
                chip.secondsAwayToNext = result.next.secondsAway;
              }
              if (result.reached !== null) {
                const prevCut = lookup.get({
                  ageGroupId: ageGroupToday.id,
                  eventDistance,
                  eventStroke,
                  course,
                  sex,
                  levelId: result.reached.id,
                });
                if (prevCut !== undefined) {
                  chip.previousLevelCutHundredths = prevCut;
                  chip.previousLevelCutString = formatSwimTime(prevCut);
                }
              }
              if (
                chip.previousLevelCutHundredths !== null &&
                chip.nextLevelCutHundredths !== null &&
                chip.previousLevelCutHundredths > chip.nextLevelCutHundredths
              ) {
                const span = chip.previousLevelCutHundredths - chip.nextLevelCutHundredths;
                const dropped = chip.previousLevelCutHundredths - pbHundredths;
                const raw = (dropped / span) * 100;
                chip.progressPercent = Math.max(0, Math.min(100, raw));
              }

              // Chart cut lines: reached + up to 2 above. If nothing
              // reached, take the three slowest cuts that exist.
              const reachedIndex = chip.ladder.findIndex(
                (line) => line.levelName === result.reached?.name,
              );
              chip.chartCutLines = chip.ladder.slice(Math.max(reachedIndex, 0)).slice(0, 3);
            } else {
              const result = cutsForQualifyingSet(common);
              if (result.cut !== null) {
                if (result.qualified) {
                  chip.qualifiedLevelName = result.cut.level.name;
                  chip.qualifiedCutHundredths = result.cut.cutHundredths;
                  chip.qualifiedCutString = formatSwimTime(result.cut.cutHundredths);
                } else if (result.secondsAway !== null) {
                  chip.qualifiedLevelName = null;
                  chip.qualifiedCutHundredths = result.cut.cutHundredths;
                  chip.qualifiedCutString = formatSwimTime(result.cut.cutHundredths);
                  chip.secondsAwayToQualify = result.secondsAway;
                }
                chip.chartCutLines = [
                  {
                    levelName: result.cut.level.name,
                    cutHundredths: result.cut.cutHundredths,
                    cutString: formatSwimTime(result.cut.cutHundredths),
                  },
                ];
              }
            }
          }
          perSet.push(chip);
        }
      }

      const history: TimesViewHistoryRow[] = [];
      let runningBest: number | null = null;
      let runningHighestLevelOrder = 0;
      const oldestFirst = [...eventRows].reverse();
      const primaryContext =
        primaryLevelsSet !== null ? perSetContext.get(primaryLevelsSet.id) : null;
      const primaryAgeGroup = primaryContext?.ageGroupToday ?? null;
      const primaryLookup =
        primaryLevelsSet !== null ? cutsBySetLookup.get(primaryLevelsSet.id) ?? null : null;
      const primaryHasCut =
        primaryLevelsSet !== null && primaryAgeGroup !== null
          ? hasCutByEvent
              .get(primaryLevelsSet.id)!
              .has(makeEventKey(primaryAgeGroup.id, eventDistance, eventStroke, course, sex))
          : false;

      const perSwimRow: Array<{ row: SwimRow; isPb: boolean; newCutLabel: string | null }> = [];
      for (const row of oldestFirst) {
        let isPb = false;
        let newCutLabel: string | null = null;
        if (!row.isDq && row.timeHundredths !== null) {
          if (runningBest === null || row.timeHundredths < runningBest) {
            runningBest = row.timeHundredths;
            isPb = true;
          }
          if (
            primaryLevelsSet !== null &&
            primaryAgeGroup !== null &&
            primaryLookup !== null &&
            primaryHasCut
          ) {
            const result = cutsForLevelsSet({
              pbHundredths: row.timeHundredths,
              ageGroup: primaryAgeGroup,
              eventDistance,
              eventStroke,
              course,
              sex,
              set: primaryLevelsSet,
              cuts: primaryLookup,
            });
            const reachedOrder = result.reached?.displayOrder ?? 0;
            if (reachedOrder > runningHighestLevelOrder) {
              newCutLabel = result.reached?.name ?? null;
              runningHighestLevelOrder = reachedOrder;
            }
          }
        }
        perSwimRow.push({ row, isPb, newCutLabel });
      }
      for (const entry of perSwimRow.reverse()) {
        const { row, isPb, newCutLabel } = entry;
        const timeString =
          row.timeHundredths === null
            ? "DQ"
            : row.isDq
            ? `DQ · ${formatSwimTime(row.timeHundredths)}`
            : formatSwimTime(row.timeHundredths);
        history.push({
          swimId: row.id,
          meetId: row.meetId,
          meetName: row.meetName,
          swumOn: row.swumOn,
          timeHundredths: row.timeHundredths,
          timeString,
          isDq: row.isDq,
          isPb,
          newCutLabel,
        });
      }

      events.push({
        eventDistance,
        eventStroke,
        course,
        bestTimeHundredths: pbHundredths,
        bestTimeString: pbHundredths !== null ? formatSwimTime(pbHundredths) : null,
        bestMeetId: pbRow?.meetId ?? null,
        bestMeetName: pbRow?.meetName ?? null,
        bestSwumOn: pbRow?.swumOn ?? null,
        perSet,
        history,
      });
    }

    events.sort((a, b) => {
      if (a.eventDistance !== b.eventDistance) return a.eventDistance - b.eventDistance;
      return STROKE_SORT[a.eventStroke] - STROKE_SORT[b.eventStroke];
    });

    const focus = focusEventsForSwimmer({
      pbsByEvent,
      swimmer: { sex, birthDate },
      meetStartDate: today,
      sets: resolvedSets,
      cutsBySet: cutsBySetLookup,
      n: 3,
    });
    const focusEventsOut: TimesViewFocusEvent[] = focus.map((entry) => {
      const set = resolvedSetById.get(entry.setId);
      return {
        setId: entry.setId,
        setName: setNameById.get(entry.setId) ?? set?.key ?? "",
        eventDistance: entry.eventDistance,
        eventStroke: entry.eventStroke,
        label: entry.label,
        secondsAway: entry.secondsAway,
        percentAway: entry.percentAway,
      };
    });

    const setsOut: TimesViewSetSummary[] = [];
    for (const set of resolvedSets) {
      const ctx = perSetContext.get(set.id);
      const ageGroupToday = ctx?.ageGroupToday ?? null;
      const setRow = setRowById.get(set.id)!;
      setsOut.push({
        id: set.id,
        key: set.key,
        name: setRow.name,
        kind: set.kind,
        validFrom: setRow.validFrom,
        validTo: setRow.validTo,
        ageGroupKey: ageGroupToday?.key ?? null,
        ageGroupLabel:
          ageGroupToday !== null ? sexAgeGroupLabel(sex, ageGroupToday.label) : null,
        agingUp: ctx?.agingUp ?? null,
      });
    }

    courses.push({
      course,
      swimCount: rows.length,
      sets: setsOut,
      events,
      focusEvents: focusEventsOut,
    });
  }

  courses.sort((a, b) => {
    if (b.swimCount !== a.swimCount) return b.swimCount - a.swimCount;
    return COURSE_SORT[a.course] - COURSE_SORT[b.course];
  });

  return {
    swimmer: {
      id: swimmerId,
      firstName,
      lastName,
      sex,
      ageTodayLabel:
        ageTodayLabel !== null ? sexAgeGroupLabel(sex, ageTodayLabel) : null,
    },
    defaultCourse,
    courses,
  };
}
