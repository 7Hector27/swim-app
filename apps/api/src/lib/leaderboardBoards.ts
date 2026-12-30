import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import {
  LEADERBOARD_BOARDS,
  MIN_SWIMMERS_PER_EVENT_LIST,
  ageToGroup,
  calculateAge,
  currentSeasonStartYear,
  formatSwimTime,
  lanePosition,
  rankLeaderboardSwims,
  todayLA,
  type AgeGroup,
  type CoachLeaderboardList,
  type CoachLeaderboardRow,
  type Course,
  type LeaderboardBoardConfig,
  type LeaderboardBoardId,
  type LeaderboardCut,
  type League,
  type NotPublicList,
  type PublicLeaderboardList,
  type Sex,
  type SwimStroke,
} from "@swim-app/shared";

import { db } from "../db/client";
import { isActiveSwimmer } from "../db/queries";
import { leagueRegistrations, meetSwims, meets, swimmers } from "../db/schema";
import {
  STANDARD_ORDER,
  ageGroupKeyFor,
  loadStandardsForSet,
  type RawStandard,
  type StandardAgeGroup,
} from "./leaderboard";

export interface BoardSwimmer {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  sex: Sex;
}

export interface BoardRegistration {
  swimmerId: string;
  league: League;
  seasonStartYear: number;
  registeredOn: string;
}

export interface BestSwim {
  swimmerId: string;
  eventDistance: number;
  eventStroke: SwimStroke;
  course: Course;
  timeHundredths: number;
  meetName: string | null;
}

export interface BoardData {
  today: string;
  swimmers: BoardSwimmer[];
  registrations: BoardRegistration[];
  bestSwims: BestSwim[];
  ageGroups: StandardAgeGroup[];
  standards: RawStandard[];
}

export interface BuiltBoard {
  id: LeaderboardBoardId;
  lists: CoachLeaderboardList[];
  notPublic: NotPublicList[];
}

interface BoardEntry {
  firstName: string;
  lastInitial: string;
  age: number;
  ageGroup: AgeGroup;
  sex: Sex;
  meetName: string | null;
  timeHundredths: number;
  cuts: readonly LeaderboardCut[];
}

type ListKey = Pick<
  CoachLeaderboardList,
  "course" | "eventDistance" | "eventStroke" | "group"
>;

const AGE_RANGE_BY_GROUP: Record<AgeGroup, readonly [number, number]> = {
  "6-under": [0, 6],
  "7-8": [7, 8],
  "9-10": [9, 10],
  "11-12": [11, 12],
  "13-14": [13, 14],
  "15-18": [15, 18],
};
const AGE_GROUP_ORDER = Object.keys(AGE_RANGE_BY_GROUP) as AgeGroup[];
const COURSE_ORDER: readonly Course[] = ["scy", "scm", "lcm"];
const STROKE_ORDER: readonly SwimStroke[] = [
  "free",
  "back",
  "breast",
  "fly",
  "im",
];
// The pool view draws one flag per level, B to AAAA.
const LEVEL_COUNT = Object.keys(STANDARD_ORDER).length;

function cutKey(
  ageGroupKey: string,
  sex: Sex,
  swim: Pick<BestSwim, "course" | "eventDistance" | "eventStroke">,
): string {
  return [
    ageGroupKey,
    sex,
    swim.course,
    swim.eventDistance,
    swim.eventStroke,
  ].join("|");
}

// Slowest cut first. Events missing a level are dropped so flags always line up.
function indexCuts(
  standards: readonly RawStandard[],
): Map<string, LeaderboardCut[]> {
  const cutsByKey = new Map<string, LeaderboardCut[]>();
  for (const standard of standards) {
    const key = cutKey(standard.ageGroup, standard.sex, standard);
    const cuts = cutsByKey.get(key) ?? [];
    cuts.push({
      name: standard.standardName,
      cutHundredths: standard.cutTimeHundredths,
    });
    cutsByKey.set(key, cuts);
  }
  for (const [key, cuts] of cutsByKey) {
    if (cuts.length !== LEVEL_COUNT) cutsByKey.delete(key);
    else
      cuts.sort(
        (left, right) => STANDARD_ORDER[left.name] - STANDARD_ORDER[right.name],
      );
  }
  return cutsByKey;
}

// The one cut bracket a whole age group swims in, or null when it spans two
// (15-18 covers USA Swimming's 15-16 and 17-18).
function sharedCutBracket(
  ageGroup: AgeGroup,
  brackets: readonly StandardAgeGroup[],
): string | null {
  const [youngest, oldest] = AGE_RANGE_BY_GROUP[ageGroup];
  const bracket = brackets.find(
    ({ minAge, maxAge }) =>
      (minAge === null || minAge <= youngest) &&
      (maxAge === null || maxAge >= oldest),
  );
  return bracket?.key ?? null;
}

function roundToTenth(value: number | null): number | null {
  return value === null ? null : Math.round(value * 10) / 10;
}

function compareLists(left: ListKey, right: ListKey): number {
  const groupRank = (list: ListKey) =>
    list.group === null
      ? 0
      : AGE_GROUP_ORDER.indexOf(list.group.ageGroup) * 2 +
        (list.group.sex === "female" ? 0 : 1);
  return (
    COURSE_ORDER.indexOf(left.course) - COURSE_ORDER.indexOf(right.course) ||
    groupRank(left) - groupRank(right) ||
    left.eventDistance - right.eventDistance ||
    STROKE_ORDER.indexOf(left.eventStroke) -
      STROKE_ORDER.indexOf(right.eventStroke)
  );
}

function rankList(
  config: LeaderboardBoardConfig,
  key: ListKey,
  entries: readonly BoardEntry[],
  hasFlags: boolean,
): CoachLeaderboardList {
  const ranked = rankLeaderboardSwims(config.ranking, entries);
  const leaderHundredths = ranked[0]?.timeHundredths ?? 0;
  const rows = ranked.map((entry): CoachLeaderboardRow => ({
    rank: entry.rank,
    firstName: entry.firstName,
    lastInitial: entry.lastInitial,
    ageGroup: entry.ageGroup,
    sex: entry.sex,
    time: formatSwimTime(entry.timeHundredths),
    cut: entry.cut,
    percentPastCut: roundToTenth(entry.percentPastCut),
    percentToFirstCut: roundToTenth(entry.percentToFirstCut),
    lanePosition: lanePosition({
      ranking: config.ranking,
      swim: entry,
      leaderHundredths,
      hasFlags,
    }),
    age: entry.age,
    meetName: entry.meetName,
  }));
  return { ...key, hasFlags, rows };
}

// `ageDates` holds everyone on this board and the date their age is taken on.
function buildListsFor(
  config: LeaderboardBoardConfig,
  data: BoardData,
  ageDates: ReadonlyMap<string, string>,
): BuiltBoard {
  const swimmerById = new Map(
    data.swimmers.map((swimmer) => [swimmer.id, swimmer]),
  );
  const cutsByKey = indexCuts(data.standards);
  const grouped = new Map<
    string,
    { key: ListKey; hasFlags: boolean; entries: BoardEntry[] }
  >();

  for (const swim of data.bestSwims) {
    const swimmer = swimmerById.get(swim.swimmerId);
    const ageDate = ageDates.get(swim.swimmerId);
    if (!swimmer || !ageDate) continue;
    const age = calculateAge(swimmer.birthDate, ageDate);
    const ageGroup = ageToGroup(age);
    if (ageGroup === null) continue;

    const groupBracket =
      config.ranking === "time"
        ? sharedCutBracket(ageGroup, data.ageGroups)
        : null;
    const bracket =
      groupBracket ??
      ageGroupKeyFor(swimmer.birthDate, ageDate, data.ageGroups);
    const cuts =
      (bracket && cutsByKey.get(cutKey(bracket, swimmer.sex, swim))) || [];
    // Without a published cut there is nothing to compare across ages.
    if (config.ranking === "cuts" && cuts.length === 0) continue;

    const group =
      config.ranking === "cuts" ? null : { sex: swimmer.sex, ageGroup };
    const mapKey = [
      swim.course,
      swim.eventDistance,
      swim.eventStroke,
      group?.sex ?? "",
      group?.ageGroup ?? "",
    ].join("|");
    const list = grouped.get(mapKey) ?? {
      key: {
        course: swim.course,
        eventDistance: swim.eventDistance,
        eventStroke: swim.eventStroke,
        group,
      },
      hasFlags:
        config.ranking === "cuts" || (groupBracket !== null && cuts.length > 0),
      entries: [],
    };
    list.entries.push({
      firstName: swimmer.firstName,
      lastInitial: swimmer.lastName.charAt(0).toUpperCase(),
      age,
      ageGroup,
      sex: swimmer.sex,
      meetName: swim.meetName,
      timeHundredths: swim.timeHundredths,
      cuts,
    });
    grouped.set(mapKey, list);
  }

  const lists: CoachLeaderboardList[] = [];
  const notPublic: NotPublicList[] = [];
  for (const { key, hasFlags, entries } of grouped.values()) {
    if (entries.length >= MIN_SWIMMERS_PER_EVENT_LIST) {
      lists.push(rankList(config, key, entries, hasFlags));
    } else {
      notPublic.push({
        ...key,
        boardId: config.id,
        swimmerCount: entries.length,
      });
    }
  }
  return {
    id: config.id,
    lists: lists.sort(compareLists),
    notPublic: notPublic.sort(compareLists),
  };
}

function ageDatesForYear(
  data: BoardData,
  league: League,
  year: number,
): Map<string, string> {
  return new Map(
    data.registrations
      .filter(
        (registration) =>
          registration.league === league &&
          registration.seasonStartYear === year,
      )
      // Summer league scores swimmers at their registration age (ADR 023).
      .map((registration) => [
        registration.swimmerId,
        league === "summer_league" ? registration.registeredOn : data.today,
      ]),
  );
}

export function buildLeaderboardBoards(data: BoardData): BuiltBoard[] {
  return LEADERBOARD_BOARDS.map((config) => {
    if (config.league === null) {
      const everyone = new Map(
        data.swimmers.map((swimmer) => [swimmer.id, data.today]),
      );
      return buildListsFor(config, data, everyone);
    }
    const year = currentSeasonStartYear(config.league, data.today);
    const current = buildListsFor(
      config,
      data,
      ageDatesForYear(data, config.league, year),
    );
    if (current.lists.length > 0 || !config.keepsPreviousYear) return current;
    const previous = buildListsFor(
      config,
      data,
      ageDatesForYear(data, config.league, year - 1),
    );
    return previous.lists.length > 0 ? previous : current;
  });
}

// Copies the public fields by name, so a new coach-only field can't slip out.
export function toPublicList(
  list: CoachLeaderboardList,
): PublicLeaderboardList {
  return {
    course: list.course,
    eventDistance: list.eventDistance,
    eventStroke: list.eventStroke,
    group: list.group,
    hasFlags: list.hasFlags,
    rows: list.rows.map((row) => ({
      rank: row.rank,
      firstName: row.firstName,
      lastInitial: row.lastInitial,
      ageGroup: row.ageGroup,
      sex: row.sex,
      time: row.time,
      cut: row.cut,
      percentPastCut: row.percentPastCut,
      percentToFirstCut: row.percentToFirstCut,
      lanePosition: row.lanePosition,
    })),
  };
}

async function loadBestSwims(swimmerIds: string[]): Promise<BestSwim[]> {
  if (swimmerIds.length === 0) return [];
  const rows = await db
    .selectDistinctOn(
      [
        meetSwims.swimmerId,
        meetSwims.eventDistance,
        meetSwims.eventStroke,
        meetSwims.course,
      ],
      {
        swimmerId: meetSwims.swimmerId,
        eventDistance: meetSwims.eventDistance,
        eventStroke: meetSwims.eventStroke,
        course: meetSwims.course,
        timeHundredths: meetSwims.timeHundredths,
        meetName: meets.name,
      },
    )
    .from(meetSwims)
    .leftJoin(meets, eq(meets.id, meetSwims.meetId))
    .where(
      and(
        eq(meetSwims.swimType, "meet"),
        eq(meetSwims.isDq, false),
        isNotNull(meetSwims.timeHundredths),
        inArray(meetSwims.swimmerId, swimmerIds),
      ),
    )
    .orderBy(
      meetSwims.swimmerId,
      meetSwims.eventDistance,
      meetSwims.eventStroke,
      meetSwims.course,
      asc(meetSwims.timeHundredths),
      asc(meetSwims.swumOn),
    );
  return rows.flatMap((row) =>
    row.timeHundredths === null
      ? []
      : [{ ...row, timeHundredths: row.timeHundredths }],
  );
}

// Opted-in, active swimmers only, for the public and the coach alike: the
// coach tab shows what families see.
export async function loadLeaderboardBoards(): Promise<BuiltBoard[]> {
  const today = todayLA();
  const [swimmerRows, registrations, { ageGroups, standards }] =
    await Promise.all([
      db
        .select({
          id: swimmers.id,
          firstName: swimmers.firstName,
          lastName: swimmers.lastName,
          birthDate: swimmers.birthDate,
          sex: swimmers.sex,
        })
        .from(swimmers)
        .where(and(isActiveSwimmer, eq(swimmers.isPublic, true))),
      db
        .select({
          swimmerId: leagueRegistrations.swimmerId,
          league: leagueRegistrations.league,
          seasonStartYear: leagueRegistrations.seasonStartYear,
          registeredOn: leagueRegistrations.registeredOn,
        })
        .from(leagueRegistrations)
        .where(isNull(leagueRegistrations.withdrawnAt)),
      loadStandardsForSet("usa-swimming", today),
    ]);
  const bestSwims = await loadBestSwims(
    swimmerRows.map((swimmer) => swimmer.id),
  );
  return buildLeaderboardBoards({
    today,
    swimmers: swimmerRows,
    registrations,
    bestSwims,
    ageGroups,
    standards,
  });
}
