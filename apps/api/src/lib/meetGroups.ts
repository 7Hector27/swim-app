import { and, eq, isNull } from "drizzle-orm";
import {
  LEADERBOARD_BOARDS,
  currentSeasonStartYear,
  todayLA,
  type League,
  type MeetGroup,
} from "@swim-app/shared";

import { db } from "../db/client";
import { isActiveSwimmer } from "../db/queries";
import { leagueRegistrations, swimmers } from "../db/schema";

interface GroupRegistration {
  swimmerId: string;
  league: League;
  seasonStartYear: number;
}

// One group per league board. A board that keeps the previous year also keeps
// its group until someone registers for the new one.
export function buildMeetGroups(
  registrations: readonly GroupRegistration[],
  today: string,
): MeetGroup[] {
  return LEADERBOARD_BOARDS.flatMap(({ league, keepsPreviousYear }) => {
    if (league === null) return [];
    const year = currentSeasonStartYear(league, today);
    const idsFor = (seasonStartYear: number) =>
      registrations
        .filter(
          (registration) =>
            registration.league === league &&
            registration.seasonStartYear === seasonStartYear,
        )
        .map((registration) => registration.swimmerId);
    const current = idsFor(year);
    const swimmerIds =
      current.length === 0 && keepsPreviousYear ? idsFor(year - 1) : current;
    return [{ league, swimmerIds }];
  });
}

export async function loadMeetGroups(): Promise<MeetGroup[]> {
  const registrations = await db
    .select({
      swimmerId: leagueRegistrations.swimmerId,
      league: leagueRegistrations.league,
      seasonStartYear: leagueRegistrations.seasonStartYear,
    })
    .from(leagueRegistrations)
    .innerJoin(swimmers, eq(swimmers.id, leagueRegistrations.swimmerId))
    .where(and(isActiveSwimmer, isNull(leagueRegistrations.withdrawnAt)));
  return buildMeetGroups(registrations, todayLA());
}
