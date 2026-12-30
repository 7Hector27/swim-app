import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  ageGroupForSwimmer,
  ageOnDate,
  agingUpSoon,
  cutsForLevelsSet,
  cutsForQualifyingSet,
  todayLA,
  type CoachTimesBoardQuery,
  type CoachTimesBoardResponse,
  type Course,
  type CutLookup,
  type CutLookupKey,
  type ResolvedSet,
  type Sex,
  type SwimStroke,
  type TimesBoardAgingUpRow,
  type TimesBoardClosestRow,
  type TimesBoardLeagueFilter,
  type TimesBoardLeagueOption,
  type TimesBoardRecentMeet,
  type TimesBoardSetOption,
} from "@swim-app/shared";

import { db } from "../db/client";
import {
  leagueRegistrations,
  meetEntries,
  meetSwims,
  meets,
  standardCuts,
  standardSetAgeGroups,
  standardSetLevels,
  standardSets,
  swimmers,
} from "../db/schema";
import { formatSwimTime } from "./swimTime";

// Keep the nav subtitle readable; the mock renders the course inline too.
const COURSE_LABELS: Record<Course, string> = { scy: "SCY", scm: "SCM", lcm: "LCM" };

const LEAGUE_LABELS: Record<TimesBoardLeagueFilter, string> = {
  all: "All swimmers",
  club: "Club Swim",
  summer_league: "Seahawks",
};

// The mock renders ~3-4 rows; a few extra gives the UI room to scroll
// without a second fetch. One season of meets rarely exceeds a dozen.
const RECENT_MEETS_LIMIT = 10;

// "September 2026" — the server owns this label so the new-cuts tile copy
// stays consistent with the rest of the app's date rendering.
const MONTH_FULL = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

// Most-recent Sep 1 on or before `today` (LA zone). "This season" boundary
// per the spec. Returns an ISO yyyy-mm-dd.
export function mostRecentSeptemberFirst(today: string): string {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const day = Number(today.slice(8, 10));
  if (month > 9 || (month === 9 && day >= 1)) return `${year}-09-01`;
  return `${year - 1}-09-01`;
}

function seasonLabel(seasonStartIso: string): string {
  const year = Number(seasonStartIso.slice(0, 4));
  const monthIdx = Number(seasonStartIso.slice(5, 7)) - 1;
  const month = MONTH_FULL[monthIdx] ?? "September";
  return `${month} ${year}`;
}

function sexAgeGroupLabel(sex: Sex, ageGroupLabel: string): string {
  return `${sex === "female" ? "Girls" : "Boys"} ${ageGroupLabel}`;
}

function lastInitialOf(lastName: string): string {
  const trimmed = lastName.trim();
  if (trimmed.length === 0) return "";
  return `${trimmed[0]!.toUpperCase()}.`;
}

interface SwimmerRow {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  sex: Sex;
}

interface MeetSwimRow {
  swimId: string;
  swimmerId: string;
  meetId: string | null;
  meetName: string | null;
  meetStartDate: string | null;
  eventDistance: number;
  eventStroke: SwimStroke;
  course: Course;
  timeHundredths: number;
  swumOn: string;
}

interface SwimmerEventKey {
  swimmerId: string;
  eventDistance: number;
  eventStroke: SwimStroke;
  course: Course;
}

const makeSwimmerEventKey = (k: SwimmerEventKey): string =>
  `${k.swimmerId}|${k.eventDistance}|${k.eventStroke}|${k.course}`;

const makeCutKey = (key: CutLookupKey): string =>
  `${key.ageGroupId}|${key.eventDistance}|${key.eventStroke}|${key.course}|${key.sex}|${key.levelId}`;

// Resolve the "set in play" for the board. Prefer the one matching
// `setKey`; otherwise USA Swimming; otherwise the first currently-valid
// set. Returns null when nothing is in window today (brand-new DB, or
// every set has expired).
async function pickActiveSet(
  today: string,
  preferredKey: string,
): Promise<{
  summary: {
    id: string;
    key: string;
    name: string;
    kind: "levels" | "qualifying";
    validFrom: string;
    validTo: string;
  };
  all: Array<{ id: string; key: string; name: string; kind: "levels" | "qualifying" }>;
} | null> {
  const rows = await db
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
    // Name is the primary sort; `validFrom` disambiguates two sets that
    // share a display label (e.g. two overlapping ISL windows during a
    // mid-period amendment), and `id` is a final tie-breaker so the order
    // never depends on Postgres row order.
    .orderBy(asc(standardSets.name), asc(standardSets.validFrom), asc(standardSets.id));
  if (rows.length === 0) return null;
  const summary =
    rows.find((row) => row.key === preferredKey) ??
    rows.find((row) => row.key === "usa-swimming") ??
    rows[0]!;
  return {
    summary,
    all: rows.map((row) => ({ id: row.id, key: row.key, name: row.name, kind: row.kind })),
  };
}

// Build a ResolvedSet + a CutLookup for one standard set. Pulled out so
// both the main board query and the aging-up note helper can share the
// same catalog of cuts without re-querying.
async function loadSetDetail(setId: string): Promise<{
  resolved: ResolvedSet;
  lookup: CutLookup;
  // Set of event keys that have *any* cut row in this set, used to decide
  // "has a cut for this age group / event / sex" without scanning every
  // level.
  hasCutByEvent: Set<string>;
  cutMap: Map<string, number>;
}> {
  const [setRow, levels, groups, cuts] = await Promise.all([
    db
      .select({
        id: standardSets.id,
        key: standardSets.key,
        kind: standardSets.kind,
      })
      .from(standardSets)
      .where(eq(standardSets.id, setId))
      .limit(1),
    db
      .select({
        id: standardSetLevels.id,
        name: standardSetLevels.name,
        displayOrder: standardSetLevels.displayOrder,
      })
      .from(standardSetLevels)
      .where(eq(standardSetLevels.standardSetId, setId))
      .orderBy(asc(standardSetLevels.displayOrder)),
    db
      .select({
        id: standardSetAgeGroups.id,
        key: standardSetAgeGroups.key,
        label: standardSetAgeGroups.label,
        minAge: standardSetAgeGroups.minAge,
        maxAge: standardSetAgeGroups.maxAge,
      })
      .from(standardSetAgeGroups)
      .where(eq(standardSetAgeGroups.standardSetId, setId))
      .orderBy(asc(standardSetAgeGroups.displayOrder)),
    db
      .select({
        levelId: standardCuts.standardLevelId,
        ageGroupId: standardCuts.ageGroupId,
        eventDistance: standardCuts.eventDistance,
        eventStroke: standardCuts.eventStroke,
        course: standardCuts.course,
        sex: standardCuts.sex,
        cutTimeHundredths: standardCuts.cutTimeHundredths,
      })
      .from(standardCuts)
      .where(eq(standardCuts.standardSetId, setId)),
  ]);
  const first = setRow[0]!;
  const resolved: ResolvedSet = {
    id: first.id,
    key: first.key,
    kind: first.kind,
    levels: levels.map((level) => ({
      id: level.id,
      name: level.name,
      displayOrder: level.displayOrder,
    })),
    ageGroups: groups.map((group) => ({
      id: group.id,
      key: group.key,
      label: group.label,
      minAge: group.minAge,
      maxAge: group.maxAge,
    })),
  };
  const cutMap = new Map<string, number>();
  const hasCutByEvent = new Set<string>();
  for (const cut of cuts) {
    cutMap.set(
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
    hasCutByEvent.add(
      `${cut.ageGroupId}|${cut.eventDistance}|${cut.eventStroke}|${cut.course}|${cut.sex}`,
    );
  }
  const lookup: CutLookup = { get: (key) => cutMap.get(makeCutKey(key)) };
  return { resolved, lookup, hasCutByEvent, cutMap };
}

// League-registration filter. "all" returns every active swimmer; the
// others look at *current-season* registrations only (same seasonal
// logic the roster uses so the filter counts match the coach's mental
// model of "who's on my club team right now").
async function swimmerIdsForLeague(
  league: TimesBoardLeagueFilter,
  allSwimmerIds: string[],
  today: string,
): Promise<string[]> {
  if (league === "all") return allSwimmerIds;
  if (allSwimmerIds.length === 0) return [];
  const { currentSeasonStartYear } = await import("@swim-app/shared");
  const seasonYear = currentSeasonStartYear(league, today);
  const rows = await db
    .select({ swimmerId: leagueRegistrations.swimmerId })
    .from(leagueRegistrations)
    .where(
      and(
        inArray(leagueRegistrations.swimmerId, allSwimmerIds),
        eq(leagueRegistrations.league, league),
        eq(leagueRegistrations.seasonStartYear, seasonYear),
        isNull(leagueRegistrations.withdrawnAt),
      ),
    );
  const ids = new Set(rows.map((row) => row.swimmerId));
  return allSwimmerIds.filter((id) => ids.has(id));
}

// Full pass of the "walk oldest → newest, flag each swim as a PB/new-cut"
// logic the Phase 4 history already uses, but aggregated across every
// swimmer × event × course so the summary tiles (new cuts, within-1s,
// closest-to-cut) all share one scan.
interface ScanOutput {
  // (swimmer, event, stroke, course) → best time so far at the end of the
  // period, plus the meet it was swum at. Nulls mean no non-DQ swim.
  pbs: Map<string, { pbHundredths: number; meetId: string | null; meetName: string | null }>;
  // Every "new cut hit" since seasonStart. One entry per swim where the
  // running highest-level-in-this-event rose.
  newCutsThisSeason: Array<{
    swimmerId: string;
    eventDistance: number;
    eventStroke: SwimStroke;
    course: Course;
    levelName: string;
  }>;
  // PBs at the most recent meet, by the same rule as the Meets list: beat the
  // best from before the meet. First swims don't count.
  recentMeetPbCount: number;
}

export function scanSwimHistories(
  swimsBySwimmer: Map<string, MeetSwimRow[]>,
  swimmersById: Map<string, SwimmerRow>,
  set: ResolvedSet,
  lookup: CutLookup,
  seasonStart: string,
  mostRecentMeet: { meetId: string; startDate: string } | null,
): ScanOutput {
  const pbs = new Map<
    string,
    { pbHundredths: number; meetId: string | null; meetName: string | null }
  >();
  const newCutsThisSeason: ScanOutput["newCutsThisSeason"] = [];
  let recentMeetPbCount = 0;

  for (const [swimmerId, swimList] of swimsBySwimmer) {
    const swimmer = swimmersById.get(swimmerId);
    if (!swimmer) continue;
    // Oldest first, same shape as Phase 4 history.
    const ordered = [...swimList].sort((a, b) => {
      if (a.swumOn !== b.swumOn) return a.swumOn < b.swumOn ? -1 : 1;
      return a.swimId < b.swimId ? -1 : 1;
    });
    // Running state per (event, stroke, course).
    const runningBest = new Map<string, number>();
    const runningTopLevel = new Map<string, number>();
    // Resolve the age group AT THE SWIM DATE so a swim right before a
    // birthday still scores against the swimmer's then-age group. The
    // alternative (age-today) would misattribute cuts the swimmer no
    // longer qualifies for.
    // The best in each event before the most recent meet started.
    const bestBeforeRecentMeet = new Map<string, number>();
    for (const swim of ordered) {
      const key = `${swim.eventDistance}|${swim.eventStroke}|${swim.course}`;
      if (mostRecentMeet !== null) {
        const bestBefore = bestBeforeRecentMeet.get(key);
        if (swim.meetId === mostRecentMeet.meetId) {
          if (bestBefore !== undefined && swim.timeHundredths < bestBefore) {
            recentMeetPbCount += 1;
          }
        } else if (swim.swumOn < mostRecentMeet.startDate) {
          bestBeforeRecentMeet.set(key, Math.min(bestBefore ?? Infinity, swim.timeHundredths));
        }
      }
      const prevBest = runningBest.get(key);
      const isPb = prevBest === undefined || swim.timeHundredths < prevBest;
      if (!isPb) continue;
      runningBest.set(key, swim.timeHundredths);
      pbs.set(
        makeSwimmerEventKey({
          swimmerId,
          eventDistance: swim.eventDistance,
          eventStroke: swim.eventStroke,
          course: swim.course,
        }),
        {
          pbHundredths: swim.timeHundredths,
          meetId: swim.meetId,
          meetName: swim.meetName,
        },
      );
      // Age group on meet start date (fallback to swum_on if we have no
      // meet date — shouldn't happen for ADR 0045 rows, but keeps the
      // function defensive).
      const ageDate = swim.meetStartDate ?? swim.swumOn;
      const ageGroup = ageGroupForSwimmer(swimmer.birthDate, ageDate, set);
      if (!ageGroup) continue;
      if (set.kind === "levels") {
        const result = cutsForLevelsSet({
          pbHundredths: swim.timeHundredths,
          ageGroup,
          eventDistance: swim.eventDistance,
          eventStroke: swim.eventStroke,
          course: swim.course,
          sex: swimmer.sex,
          set,
          cuts: lookup,
        });
        const reachedOrder = result.reached?.displayOrder ?? 0;
        const prevOrder = runningTopLevel.get(key) ?? 0;
        if (reachedOrder > prevOrder) {
          runningTopLevel.set(key, reachedOrder);
          if (swim.swumOn >= seasonStart && result.reached !== null) {
            newCutsThisSeason.push({
              swimmerId,
              eventDistance: swim.eventDistance,
              eventStroke: swim.eventStroke,
              course: swim.course,
              levelName: result.reached.name,
            });
          }
        }
      } else {
        // Qualifying: "new cut" = first time the running-best for this
        // event clears the single cut. `runningTopLevel` key is reused
        // as a boolean (0 = not yet qualified, 1 = qualified).
        const result = cutsForQualifyingSet({
          pbHundredths: swim.timeHundredths,
          ageGroup,
          eventDistance: swim.eventDistance,
          eventStroke: swim.eventStroke,
          course: swim.course,
          sex: swimmer.sex,
          set,
          cuts: lookup,
        });
        const prevOrder = runningTopLevel.get(key) ?? 0;
        if (result.qualified && prevOrder === 0) {
          runningTopLevel.set(key, 1);
          if (swim.swumOn >= seasonStart && result.cut !== null) {
            newCutsThisSeason.push({
              swimmerId,
              eventDistance: swim.eventDistance,
              eventStroke: swim.eventStroke,
              course: swim.course,
              levelName: result.cut.level.name,
            });
          }
        }
      }
    }
  }
  return { pbs, newCutsThisSeason, recentMeetPbCount };
}

// Pick the "closest to cut" row for one swimmer across every event they
// have a PB in. Handles both set kinds:
//   levels     → highest unreached level; progress bar between previous
//                and next cut.
//   qualifying → the single cut when the swimmer hasn't qualified yet;
//                no progress bar (only one anchor).
function closestRowForSwimmer(
  swimmer: SwimmerRow,
  swimmerPbs: Array<MeetSwimRow>,
  pbMap: Map<string, { pbHundredths: number; meetId: string | null; meetName: string | null }>,
  set: ResolvedSet,
  lookup: CutLookup,
  today: string,
): TimesBoardClosestRow | null {
  const ageGroup = ageGroupForSwimmer(swimmer.birthDate, today, set);
  if (!ageGroup) return null;
  // Distinct events the swimmer has swum. Keyed by (distance, stroke, course).
  const eventKeys = new Set<string>();
  for (const swim of swimmerPbs) {
    eventKeys.add(`${swim.eventDistance}|${swim.eventStroke}|${swim.course}`);
  }

  let best: {
    percentAway: number;
    secondsAway: number;
    row: TimesBoardClosestRow;
  } | null = null;

  for (const eventKey of eventKeys) {
    const [distanceStr, stroke, course] = eventKey.split("|") as [string, SwimStroke, Course];
    const eventDistance = Number(distanceStr);
    const pbEntry = pbMap.get(
      makeSwimmerEventKey({
        swimmerId: swimmer.id,
        eventDistance,
        eventStroke: stroke,
        course,
      }),
    );
    if (!pbEntry) continue;

    let row: TimesBoardClosestRow | null = null;
    let rowPercent = 0;
    let rowSeconds = 0;

    if (set.kind === "levels") {
      const result = cutsForLevelsSet({
        pbHundredths: pbEntry.pbHundredths,
        ageGroup,
        eventDistance,
        eventStroke: stroke,
        course,
        sex: swimmer.sex,
        set,
        cuts: lookup,
      });
      if (result.next === null) continue;
      const previousCutHundredths = result.reached
        ? lookup.get({
            ageGroupId: ageGroup.id,
            eventDistance,
            eventStroke: stroke,
            course,
            sex: swimmer.sex,
            levelId: result.reached.id,
          }) ?? null
        : null;
      const progressPercent =
        previousCutHundredths !== null && previousCutHundredths > result.next.cutHundredths
          ? Math.max(
              0,
              Math.min(
                100,
                ((previousCutHundredths - pbEntry.pbHundredths) /
                  (previousCutHundredths - result.next.cutHundredths)) *
                  100,
              ),
            )
          : null;
      row = {
        swimmerId: swimmer.id,
        firstName: swimmer.firstName,
        lastInitial: lastInitialOf(swimmer.lastName),
        age: ageOnDate(swimmer.birthDate, today),
        eventDistance,
        eventStroke: stroke,
        course,
        bestTimeHundredths: pbEntry.pbHundredths,
        bestTimeString: formatSwimTime(pbEntry.pbHundredths),
        bestMeetName: pbEntry.meetName,
        setKind: "levels",
        reachedLevelName: result.reached?.name ?? null,
        nextLevelName: result.next.level.name,
        nextLevelCutHundredths: result.next.cutHundredths,
        nextLevelCutString: formatSwimTime(result.next.cutHundredths),
        previousLevelCutHundredths: previousCutHundredths,
        previousLevelCutString:
          previousCutHundredths !== null ? formatSwimTime(previousCutHundredths) : null,
        secondsAway: result.next.secondsAway,
        percentAway: result.next.percentAway,
        progressPercent,
      };
      rowPercent = result.next.percentAway;
      rowSeconds = result.next.secondsAway;
    } else {
      // Qualifying set: single cut per event. Skip the row if the swimmer
      // has already qualified — they're done chasing in that event.
      const result = cutsForQualifyingSet({
        pbHundredths: pbEntry.pbHundredths,
        ageGroup,
        eventDistance,
        eventStroke: stroke,
        course,
        sex: swimmer.sex,
        set,
        cuts: lookup,
      });
      if (
        result.cut === null ||
        result.qualified ||
        result.secondsAway === null ||
        result.percentAway === null
      ) {
        continue;
      }
      row = {
        swimmerId: swimmer.id,
        firstName: swimmer.firstName,
        lastInitial: lastInitialOf(swimmer.lastName),
        age: ageOnDate(swimmer.birthDate, today),
        eventDistance,
        eventStroke: stroke,
        course,
        bestTimeHundredths: pbEntry.pbHundredths,
        bestTimeString: formatSwimTime(pbEntry.pbHundredths),
        bestMeetName: pbEntry.meetName,
        setKind: "qualifying",
        reachedLevelName: null,
        nextLevelName: result.cut.level.name,
        nextLevelCutHundredths: result.cut.cutHundredths,
        nextLevelCutString: formatSwimTime(result.cut.cutHundredths),
        previousLevelCutHundredths: null,
        previousLevelCutString: null,
        secondsAway: result.secondsAway,
        percentAway: result.percentAway,
        progressPercent: null,
      };
      rowPercent = result.percentAway;
      rowSeconds = result.secondsAway;
    }

    if (row === null) continue;
    if (best === null || rowPercent < best.percentAway) {
      best = { percentAway: rowPercent, secondsAway: rowSeconds, row };
    } else if (rowPercent === best.percentAway && rowSeconds < best.secondsAway) {
      best = { percentAway: rowPercent, secondsAway: rowSeconds, row };
    }
  }
  return best?.row ?? null;
}

// Short note for the Aging-up panel. We reuse the closest-row logic to
// pick an event the swimmer cares about, then compare the cut value they
// chase in the current vs. next age group. Two shapes, matching the mock:
//   - "50 Free A cut moves from 33.29 to 32.19" (same level, different cut)
//   - "Get BB in 50 Back before then"            (no cut change, just goal)
function agingUpNote(
  swimmer: SwimmerRow,
  closestRow: TimesBoardClosestRow | null,
  set: ResolvedSet,
  lookup: CutLookup,
  nextAgeGroupId: string,
): string | null {
  if (closestRow === null) return null;
  const nextLevel = set.levels.find((level) => level.name === closestRow.nextLevelName);
  if (!nextLevel) return null;
  const nextGroupCut = lookup.get({
    ageGroupId: nextAgeGroupId,
    eventDistance: closestRow.eventDistance,
    eventStroke: closestRow.eventStroke,
    course: closestRow.course,
    sex: swimmer.sex,
    levelId: nextLevel.id,
  });
  const eventLabel = `${closestRow.eventDistance} ${strokeLabel(closestRow.eventStroke)}`;
  if (nextGroupCut === undefined) {
    return `Get ${closestRow.nextLevelName} in ${eventLabel} before then`;
  }
  if (nextGroupCut === closestRow.nextLevelCutHundredths) {
    return `Get ${closestRow.nextLevelName} in ${eventLabel} before then`;
  }
  return `${eventLabel} ${closestRow.nextLevelName} cut moves from ${closestRow.nextLevelCutString} to ${formatSwimTime(nextGroupCut)}`;
}

function strokeLabel(stroke: SwimStroke): string {
  switch (stroke) {
    case "free":
      return "Free";
    case "back":
      return "Back";
    case "breast":
      return "Breast";
    case "fly":
      return "Fly";
    case "im":
      return "IM";
  }
}

export async function computeCoachTimesBoard(
  query: CoachTimesBoardQuery,
): Promise<CoachTimesBoardResponse> {
  const today = todayLA();
  const league: TimesBoardLeagueFilter = query.league ?? "all";
  const preferredSetKey = query.set ?? "usa-swimming";

  const picked = await pickActiveSet(today, preferredSetKey);

  // Universe of swimmers for the filter counts and the roster scan.
  const swimmerRows = await db
    .select({
      id: swimmers.id,
      firstName: swimmers.firstName,
      lastName: swimmers.lastName,
      birthDate: swimmers.birthDate,
      sex: swimmers.sex,
    })
    .from(swimmers)
    .where(isNull(swimmers.archivedAt))
    .orderBy(asc(swimmers.lastName), asc(swimmers.firstName));
  const swimmersById = new Map<string, SwimmerRow>(
    swimmerRows.map((row) => [row.id, { ...row }]),
  );
  const allSwimmerIds = swimmerRows.map((row) => row.id);

  // Filter pills with pre-counted swimmers per league so the UI can disable
  // the empty ones.
  const { currentSeasonStartYear } = await import("@swim-app/shared");
  const clubYear = currentSeasonStartYear("club", today);
  const summerYear = currentSeasonStartYear("summer_league", today);
  const regRows =
    allSwimmerIds.length === 0
      ? []
      : await db
          .select({ swimmerId: leagueRegistrations.swimmerId, league: leagueRegistrations.league })
          .from(leagueRegistrations)
          .where(
            and(
              inArray(leagueRegistrations.swimmerId, allSwimmerIds),
              isNull(leagueRegistrations.withdrawnAt),
              sql`(${leagueRegistrations.league} = 'club' AND ${leagueRegistrations.seasonStartYear} = ${clubYear})
                  OR (${leagueRegistrations.league} = 'summer_league' AND ${leagueRegistrations.seasonStartYear} = ${summerYear})`,
            ),
          );
  const clubIds = new Set(regRows.filter((row) => row.league === "club").map((row) => row.swimmerId));
  const summerIds = new Set(
    regRows.filter((row) => row.league === "summer_league").map((row) => row.swimmerId),
  );
  const leagueOptions: TimesBoardLeagueOption[] = [
    { key: "all", label: LEAGUE_LABELS.all, swimmerCount: allSwimmerIds.length },
    { key: "club", label: LEAGUE_LABELS.club, swimmerCount: clubIds.size },
    { key: "summer_league", label: LEAGUE_LABELS.summer_league, swimmerCount: summerIds.size },
  ];

  // Swimmer-id universe for the ranked lists, after the league filter.
  const filteredSwimmerIds = await swimmerIdsForLeague(league, allSwimmerIds, today);

  // Recent meets (header-only query, so we can compute "most recent" even
  // before loading per-swim rows).
  const recentMeetRows = await db
    .select({
      id: meets.id,
      name: meets.name,
      startDate: meets.startDate,
      endDate: meets.endDate,
      course: meets.course,
      standardSetName: standardSets.name,
    })
    .from(meets)
    .leftJoin(standardSets, eq(standardSets.id, meets.standardSetId))
    .orderBy(desc(meets.startDate), desc(meets.createdAt))
    .limit(RECENT_MEETS_LIMIT);

  // Entry + swim counts in two scoped queries so empty results don't blow
  // up the join with a cartesian.
  const recentMeetIds = recentMeetRows.map((row) => row.id);
  const [entryCountRows, swimmerCountRows] =
    recentMeetIds.length === 0
      ? ([[], []] as [Array<{ meetId: string; count: number }>, Array<{ meetId: string; count: number }>])
      : await Promise.all([
          db
            .select({
              meetId: meetEntries.meetId,
              count: sql<number>`count(*)`.mapWith(Number),
            })
            .from(meetEntries)
            .where(inArray(meetEntries.meetId, recentMeetIds))
            .groupBy(meetEntries.meetId),
          db
            .select({
              meetId: meetSwims.meetId,
              count: sql<number>`count(distinct ${meetSwims.swimmerId})`.mapWith(Number),
            })
            .from(meetSwims)
            .innerJoin(swimmers, eq(swimmers.id, meetSwims.swimmerId))
            .where(
              and(
                inArray(meetSwims.meetId, recentMeetIds),
                isNull(swimmers.archivedAt),
              ),
            )
            .groupBy(meetSwims.meetId),
        ]);
  const entryCountByMeet = new Map(entryCountRows.map((row) => [row.meetId, row.count]));
  const swimmerCountByMeet = new Map(swimmerCountRows.map((row) => [row.meetId, row.count]));

  const recentMeets: TimesBoardRecentMeet[] = recentMeetRows.map((row) => ({
    meetId: row.id,
    name: row.name,
    startDate: row.startDate,
    endDate: row.endDate,
    dateRangeLabel: meetDateRangeLabel(row.startDate, row.endDate),
    course: row.course,
    courseLabel: COURSE_LABELS[row.course],
    standardSetName: row.standardSetName ?? "USA Swimming",
    entryCount: entryCountByMeet.get(row.id) ?? 0,
    swimmersEnteredCount: swimmerCountByMeet.get(row.id) ?? 0,
  }));

  // If no set is currently valid, return an empty response that still
  // carries the roster/meets so the UI can render the shell.
  if (!picked) {
    return {
      filters: {
        standardSets: [],
        leagues: leagueOptions,
        selectedLeague: league,
      },
      set: null,
      summary: {
        newCuts: {
          cutCount: 0,
          swimmerCount: 0,
          seasonStart: mostRecentSeptemberFirst(today),
          seasonLabel: seasonLabel(mostRecentSeptemberFirst(today)),
        },
        withinOneSecondCount: 0,
        mostRecentMeetPbs: null,
      },
      closestToCut: [],
      agingUpSoon: [],
      recentMeets,
    };
  }

  const setOptions: TimesBoardSetOption[] = picked.all.map((row) => ({
    id: row.id,
    key: row.key,
    name: row.name,
    kind: row.kind,
    isSelected: row.id === picked.summary.id,
  }));
  const setDetail = await loadSetDetail(picked.summary.id);
  const seasonStart = mostRecentSeptemberFirst(today);

  // Load every meet swim for the filtered swimmers. Sorted into per-
  // swimmer buckets below. We select only the columns the scan needs so
  // the response never carries raw birthDate.
  const swimRows: MeetSwimRow[] =
    filteredSwimmerIds.length === 0
      ? []
      : (
          await db
            .select({
              swimId: meetSwims.id,
              swimmerId: meetSwims.swimmerId,
              meetId: meetSwims.meetId,
              meetName: meets.name,
              meetStartDate: meets.startDate,
              eventDistance: meetSwims.eventDistance,
              eventStroke: meetSwims.eventStroke,
              course: meetSwims.course,
              timeHundredths: meetSwims.timeHundredths,
              isDq: meetSwims.isDq,
              swumOn: meetSwims.swumOn,
            })
            .from(meetSwims)
            .leftJoin(meets, eq(meets.id, meetSwims.meetId))
            .where(
              and(
                inArray(meetSwims.swimmerId, filteredSwimmerIds),
                eq(meetSwims.swimType, "meet"),
              ),
            )
        )
          .filter(
            (row): row is typeof row & { timeHundredths: number } =>
              !row.isDq && row.timeHundredths !== null,
          )
          .map((row) => ({
            swimId: row.swimId,
            swimmerId: row.swimmerId,
            meetId: row.meetId,
            meetName: row.meetName,
            meetStartDate: row.meetStartDate,
            eventDistance: row.eventDistance,
            eventStroke: row.eventStroke,
            course: row.course,
            timeHundredths: row.timeHundredths,
            swumOn: row.swumOn,
          }));

  const swimsBySwimmer = new Map<string, MeetSwimRow[]>();
  for (const row of swimRows) {
    const bucket = swimsBySwimmer.get(row.swimmerId) ?? [];
    bucket.push(row);
    swimsBySwimmer.set(row.swimmerId, bucket);
  }

  // Most-recent-meet-with-swims is a separate query (not the top of the
  // display list) because the display list can contain empty meets the
  // coach just created. The PBs tile only makes sense against a meet
  // that has swims, so we ORDER BY start_date DESC on a joined set.
  const mostRecentMeetWithSwimsRow = await db
    .select({
      id: meets.id,
      name: meets.name,
      startDate: meets.startDate,
    })
    .from(meets)
    .innerJoin(meetSwims, eq(meetSwims.meetId, meets.id))
    .innerJoin(swimmers, eq(swimmers.id, meetSwims.swimmerId))
    .where(isNull(swimmers.archivedAt))
    .orderBy(desc(meets.startDate), desc(meets.createdAt))
    .limit(1);
  const mostRecentMeetWithSwims = mostRecentMeetWithSwimsRow[0]
    ? {
        meetId: mostRecentMeetWithSwimsRow[0].id,
        name: mostRecentMeetWithSwimsRow[0].name,
        startDate: mostRecentMeetWithSwimsRow[0].startDate,
      }
    : null;

  const scan = scanSwimHistories(
    swimsBySwimmer,
    swimmersById,
    setDetail.resolved,
    setDetail.lookup,
    seasonStart,
    mostRecentMeetWithSwims,
  );

  // New-cuts tile.
  const newCutsSwimmerIds = new Set(scan.newCutsThisSeason.map((cut) => cut.swimmerId));
  const newCuts = {
    cutCount: scan.newCutsThisSeason.length,
    swimmerCount: newCutsSwimmerIds.size,
    seasonStart,
    seasonLabel: seasonLabel(seasonStart),
  };

  // PBs at the most recent meet. The scan above only counted PBs for
  // filtered swimmers at that meet.
  const mostRecentPbs = mostRecentMeetWithSwims
    ? {
        meetId: mostRecentMeetWithSwims.meetId,
        meetName: mostRecentMeetWithSwims.name,
        pbCount: scan.recentMeetPbCount,
      }
    : null;

  // Closest-to-cut rows per filtered swimmer, then rank by percent.
  const closestRowsRaw: TimesBoardClosestRow[] = [];
  for (const swimmerId of filteredSwimmerIds) {
    const swimmer = swimmersById.get(swimmerId);
    if (!swimmer) continue;
    const swimsForSwimmer = swimsBySwimmer.get(swimmerId) ?? [];
    if (swimsForSwimmer.length === 0) continue;
    const row = closestRowForSwimmer(
      swimmer,
      swimsForSwimmer,
      scan.pbs,
      setDetail.resolved,
      setDetail.lookup,
      today,
    );
    if (row) closestRowsRaw.push(row);
  }
  closestRowsRaw.sort((a, b) => {
    if (a.percentAway !== b.percentAway) return a.percentAway - b.percentAway;
    return a.secondsAway - b.secondsAway;
  });

  const withinOneSecondCount = closestRowsRaw.filter((row) => row.secondsAway <= 1).length;

  // Aging-up list: iterate every filtered swimmer through the shared
  // helper, then pair each result with a closest-row-derived note.
  const closestBySwimmer = new Map(closestRowsRaw.map((row) => [row.swimmerId, row]));
  const agingRaw = agingUpSoon({
    swimmers: filteredSwimmerIds
      .map((id) => swimmersById.get(id))
      .filter((row): row is SwimmerRow => row !== undefined)
      .map((row) => ({ id: row.id, birthDate: row.birthDate })),
    set: setDetail.resolved,
    today,
  });
  agingRaw.sort((a, b) => (a.birthday < b.birthday ? -1 : a.birthday > b.birthday ? 1 : 0));
  const agingUpRows: TimesBoardAgingUpRow[] = agingRaw.map((entry) => {
    const swimmer = swimmersById.get(entry.swimmerId)!;
    return {
      swimmerId: swimmer.id,
      firstName: swimmer.firstName,
      lastInitial: lastInitialOf(swimmer.lastName),
      birthday: entry.birthday,
      nextAgeGroupLabel: sexAgeGroupLabel(swimmer.sex, entry.next.label),
      note: agingUpNote(
        swimmer,
        closestBySwimmer.get(swimmer.id) ?? null,
        setDetail.resolved,
        setDetail.lookup,
        entry.next.id,
      ),
    };
  });

  return {
    filters: {
      standardSets: setOptions,
      leagues: leagueOptions,
      selectedLeague: league,
    },
    set: {
      id: picked.summary.id,
      key: picked.summary.key,
      name: picked.summary.name,
      kind: picked.summary.kind,
      validFrom: picked.summary.validFrom,
      validTo: picked.summary.validTo,
    },
    summary: {
      newCuts,
      withinOneSecondCount,
      mostRecentMeetPbs: mostRecentPbs,
    },
    closestToCut: closestRowsRaw,
    agingUpSoon: agingUpRows,
    recentMeets,
  };
}

// Local wrapper so the lib file keeps its dependency list focused — the
// shared helper is the source of truth, but importing it at the top
// would mean yet another entry in the growing @swim-app/shared import.
function meetDateRangeLabel(startIso: string, endIso: string): string {
  // Inlined to avoid a second import; mirrors packages/shared/src/lib/
  // formatDateRange so updates there should flow here too.
  const MONTH_ABBREV = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ] as const;
  const sYear = Number(startIso.slice(0, 4));
  const sMonth = Number(startIso.slice(5, 7)) - 1;
  const sDay = Number(startIso.slice(8, 10));
  const eYear = Number(endIso.slice(0, 4));
  const eMonth = Number(endIso.slice(5, 7)) - 1;
  const eDay = Number(endIso.slice(8, 10));
  const startMonth = MONTH_ABBREV[sMonth]!;
  const endMonth = MONTH_ABBREV[eMonth]!;
  if (sYear === eYear && sMonth === eMonth && sDay === eDay) return `${startMonth} ${sDay}`;
  if (sYear === eYear && sMonth === eMonth) return `${startMonth} ${sDay} to ${eDay}`;
  if (sYear === eYear) return `${startMonth} ${sDay} to ${endMonth} ${eDay}`;
  return `${startMonth} ${sDay}, ${sYear} to ${endMonth} ${eDay}, ${eYear}`;
}

// Used by Cut lookups in tests.
export { makeCutKey };

// Sanity use so tree-shaking doesn't drop the symbol if the unit test
// only needs the main helper.
export type { ScanOutput, MeetSwimRow, SwimmerRow };
