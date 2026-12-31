import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import {
  DEFAULT_TIMES_BOARD_RANGE,
  agingUpSoon,
  currentSeasonStartYear,
  leaderboardBoardConfig,
  leagueDisplayName,
  todayLA,
  type CoachTimesBoardQuery,
  type CoachTimesBoardResponse,
  type League,
  type TimesBoardLeagueFilter,
} from "@swim-app/shared";

import { db } from "../db/client";
import {
  leagueRegistrations,
  meetSwims,
  meets,
  swimmers,
} from "../db/schema";
import { loadStandards } from "./standards";
import {
  RECENT_NEW_CUTS_SHOWN,
  ageGroupsWithBests,
  agingUpNote,
  boardBests,
  boardResults,
  rangeStart,
  sexAgeGroupLabel,
  swimmersWithinOneSecond,
  type BoardSwim,
} from "./timesBoard";

const DEFAULT_SET_KEY = "usa-swimming";

// Active swimmers registered with a league right now.
async function loadLeagueSwimmerIds(
  today: string,
): Promise<Record<League, Set<string>>> {
  const registeredNow = (league: League) =>
    and(
      eq(leagueRegistrations.league, league),
      eq(
        leagueRegistrations.seasonStartYear,
        currentSeasonStartYear(league, today),
      ),
    );
  const rows = await db
    .select({
      swimmerId: leagueRegistrations.swimmerId,
      league: leagueRegistrations.league,
    })
    .from(leagueRegistrations)
    .innerJoin(swimmers, eq(swimmers.id, leagueRegistrations.swimmerId))
    .where(
      and(
        isNull(swimmers.archivedAt),
        isNull(leagueRegistrations.withdrawnAt),
        or(registeredNow("club"), registeredNow("summer_league")),
      ),
    );
  const idsFor = (league: League) =>
    new Set(
      rows.filter((row) => row.league === league).map((row) => row.swimmerId),
    );
  return { club: idsFor("club"), summer_league: idsFor("summer_league") };
}

async function loadSwims(swimmerIds: string[]): Promise<BoardSwim[]> {
  if (swimmerIds.length === 0) return [];
  const rows = await db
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
      swumOn: meetSwims.swumOn,
    })
    .from(meetSwims)
    .leftJoin(meets, eq(meets.id, meetSwims.meetId))
    .where(
      and(
        inArray(meetSwims.swimmerId, swimmerIds),
        eq(meetSwims.swimType, "meet"),
        eq(meetSwims.isDq, false),
      ),
    );
  return rows.flatMap((row) =>
    row.timeHundredths === null
      ? []
      : [{ ...row, timeHundredths: row.timeHundredths }],
  );
}

// The newest meet with swims, not just the newest meet: a coach often creates
// the next one before anyone has swum in it.
async function loadLatestMeet(): Promise<{ id: string; name: string } | null> {
  const rows = await db
    .select({ id: meets.id, name: meets.name })
    .from(meets)
    .innerJoin(meetSwims, eq(meetSwims.meetId, meets.id))
    .innerJoin(swimmers, eq(swimmers.id, meetSwims.swimmerId))
    .where(isNull(swimmers.archivedAt))
    .orderBy(desc(meets.startDate), desc(meets.createdAt))
    .limit(1);
  return rows[0] ?? null;
}

export async function computeCoachTimesBoard(
  query: CoachTimesBoardQuery,
): Promise<CoachTimesBoardResponse> {
  const today = todayLA();
  const league: TimesBoardLeagueFilter = query.league ?? "all";
  const range = query.range ?? DEFAULT_TIMES_BOARD_RANGE;

  const [standards, swimmerRows, leagueSwimmerIds, latestMeet] =
    await Promise.all([
      loadStandards(),
      db
        .select({
          id: swimmers.id,
          firstName: swimmers.firstName,
          lastName: swimmers.lastName,
          birthDate: swimmers.birthDate,
          sex: swimmers.sex,
        })
        .from(swimmers)
        .where(isNull(swimmers.archivedAt))
        .orderBy(asc(swimmers.lastName), asc(swimmers.firstName)),
      loadLeagueSwimmerIds(today),
      loadLatestMeet(),
    ]);

  const filters: CoachTimesBoardResponse["filters"] = {
    standardSets: standards.setRows.map((set) => ({
      id: set.id,
      key: set.key,
      name: set.name,
    })),
    leagues: [
      {
        key: "all",
        label: leaderboardBoardConfig("master").name,
        swimmerCount: swimmerRows.length,
      },
      ...(["club", "summer_league"] as const).map((key) => ({
        key,
        label: leagueDisplayName(key),
        swimmerCount: leagueSwimmerIds[key].size,
      })),
    ],
    selectedLeague: league,
    selectedRange: range,
  };

  const setRow =
    standards.setRows.find((set) => set.key === query.set) ??
    standards.setRows.find((set) => set.key === DEFAULT_SET_KEY) ??
    standards.setRows[0];
  const set = standards.resolvedSets.find((option) => option.id === setRow?.id);
  const cuts = setRow && standards.cutsBySetLookup.get(setRow.id);
  if (!setRow || !set || !cuts) {
    return {
      filters,
      set: null,
      summary: {
        newCuts: { cutCount: 0, swimmerCount: 0 },
        withinOneSecondCount: 0,
        mostRecentMeetPbs: null,
      },
      ageGroups: [],
      bests: [],
      recentNewCuts: [],
      agingUpSoon: [],
    };
  }

  const listed =
    league === "all"
      ? swimmerRows
      : swimmerRows.filter((swimmer) => leagueSwimmerIds[league].has(swimmer.id));
  const swimmersById = new Map(listed.map((swimmer) => [swimmer.id, swimmer]));
  const swims = await loadSwims([...swimmersById.keys()]);

  const boardStandards = { set, cuts };
  const { newCuts, latestMeetPbCount } = boardResults({
    swims,
    swimmersById,
    standards: boardStandards,
    since: rangeStart(range, today),
    latestMeetId: latestMeet?.id ?? null,
  });
  const bests = boardBests({
    swims,
    swimmersById,
    standards: boardStandards,
    today,
  });

  return {
    filters,
    set: {
      id: setRow.id,
      key: setRow.key,
      name: setRow.name,
      kind: setRow.kind,
    },
    summary: {
      newCuts: {
        cutCount: newCuts.length,
        swimmerCount: new Set(newCuts.map((cut) => cut.swimmerId)).size,
      },
      withinOneSecondCount: swimmersWithinOneSecond(bests),
      mostRecentMeetPbs:
        latestMeet === null
          ? null
          : {
              meetId: latestMeet.id,
              meetName: latestMeet.name,
              pbCount: latestMeetPbCount,
            },
    },
    ageGroups: ageGroupsWithBests(set, bests),
    bests,
    recentNewCuts: newCuts.slice(0, RECENT_NEW_CUTS_SHOWN),
    agingUpSoon: agingUpSoon({ swimmers: listed, set, today })
      .sort((left, right) => left.birthday.localeCompare(right.birthday))
      .map((entry) => {
        const swimmer = swimmersById.get(entry.swimmerId)!;
        return {
          swimmerId: swimmer.id,
          firstName: swimmer.firstName,
          lastName: swimmer.lastName,
          birthday: entry.birthday,
          nextAgeGroupLabel: sexAgeGroupLabel(swimmer.sex, entry.next.label),
          note: agingUpNote({
            swimmer,
            bests,
            standards: boardStandards,
            current: entry.current,
            next: entry.next,
          }),
        };
      }),
  };
}
