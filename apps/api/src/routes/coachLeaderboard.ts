import { Router } from "express";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "../db/client";
import { leagueRegistrations, swimmers } from "../db/schema";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import { isActiveSwimmer } from "../db/queries";
import {
  CoachLeaderboardBoardsResponseSchema,
  LeaderboardQuerySchema,
  type LeaderboardQuery,
  type CoachBoardRow,
  type CoachMasterRow,
  type CoachBoardResponse,
  type CoachMasterResponse,
  type MotivationalStandardName,
  ageToGroup,
  calculateAge,
  currentSeasonStartYear,
  todayLA,
  formatSwimTime,
} from "@swim-app/shared";
import {
  ageGroupKeyFor,
  fetchPbs,
  applyFilters,
  assignRanks,
  assignMasterRanks,
  highestStandard,
  loadStandardsForSet,
} from "../lib/leaderboard";
import { loadLeaderboardBoards } from "../lib/leaderboardBoards";

export const coachLeaderboardRouter = Router();

// ── All boards ─────────────────────────────────────────────────────────────────
// The public lists as families see them, plus each swimmer's age and meet, and
// the lists still too short to publish. Coach-only: requireCoach is applied in
// routes/coach.ts.

coachLeaderboardRouter.get(
  "/leaderboard/boards",
  validate({}),
  asyncHandler(async (_req, res) => {
    const boards = await loadLeaderboardBoards();
    res.json(
      CoachLeaderboardBoardsResponseSchema.parse({
        boards: boards
          .filter((board) => board.lists.length > 0)
          .map((board) => ({ id: board.id, lists: board.lists })),
        notPublic: boards
          .flatMap((board) => board.notPublic)
          .sort((left, right) => right.swimmerCount - left.swimmerCount),
      }),
    );
  }),
);

// ── Club board ─────────────────────────────────────────────────────────────────

coachLeaderboardRouter.get(
  "/leaderboard/club",
  validate({ query: LeaderboardQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as LeaderboardQuery;
    const today = todayLA();
    const seasonYear = currentSeasonStartYear("club", today);

    const registrations = await db
      .select({ swimmerId: leagueRegistrations.swimmerId })
      .from(leagueRegistrations)
      .where(
        and(
          eq(leagueRegistrations.league, "club"),
          eq(leagueRegistrations.seasonStartYear, seasonYear),
          isNull(leagueRegistrations.withdrawnAt),
        ),
      );

    const swimmerIds = registrations.map((row) => row.swimmerId);

    const eligibleSwimmers = swimmerIds.length === 0
      ? []
      : await db
          .select({
            id: swimmers.id,
            firstName: swimmers.firstName,
            lastName: swimmers.lastName,
            birthDate: swimmers.birthDate,
            sex: swimmers.sex,
          })
          .from(swimmers)
          .where(and(isActiveSwimmer, inArray(swimmers.id, swimmerIds)));

    const pbs = await fetchPbs(eligibleSwimmers.map((swimmer) => swimmer.id));

    const swimmerMap = new Map(eligibleSwimmers.map((swimmer) => [swimmer.id, swimmer]));

    // Age group is resolved here; birthDate and id never travel past this point.
    const rawRows = pbs.flatMap((pb) => {
      const swimmer = swimmerMap.get(pb.swimmerId);
      if (!swimmer) return [];
      const ageGroup = ageToGroup(calculateAge(swimmer.birthDate, today));
      if (!ageGroup) return [];
      return [{
        firstName: swimmer.firstName,
        lastName: swimmer.lastName,
        sex: swimmer.sex,
        ageGroup,
        eventDistance: pb.eventDistance,
        eventStroke: pb.eventStroke,
        course: pb.course,
        timeHundredths: pb.timeHundredths,
      }];
    });

    const filtered = applyFilters(rawRows, query);
    const ranked = assignRanks(filtered);

    const rows: CoachBoardRow[] = ranked.map((row) => ({
      firstName: row.firstName,
      lastName: row.lastName,
      ageGroup: row.ageGroup,
      sex: row.sex,
      time: formatSwimTime(row.timeHundredths),
      eventDistance: row.eventDistance,
      eventStroke: row.eventStroke,
      course: row.course,
      rank: row.rank,
    }));

    const body: CoachBoardResponse = { rows };
    res.json(body);
  }),
);

// ── ISL board ──────────────────────────────────────────────────────────────────
// Age group uses the registered_on date, not today. See ADR 023.

coachLeaderboardRouter.get(
  "/leaderboard/isl",
  validate({ query: LeaderboardQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as LeaderboardQuery;
    const today = todayLA();
    const seasonYear = currentSeasonStartYear("summer_league", today);

    const registrations = await db
      .select({
        swimmerId: leagueRegistrations.swimmerId,
        registeredOn: leagueRegistrations.registeredOn,
      })
      .from(leagueRegistrations)
      .where(
        and(
          eq(leagueRegistrations.league, "summer_league"),
          eq(leagueRegistrations.seasonStartYear, seasonYear),
          isNull(leagueRegistrations.withdrawnAt),
        ),
      );

    const swimmerIds = registrations.map((row) => row.swimmerId);
    const registeredOnMap = new Map<string, string>(
      registrations.map((row) => [row.swimmerId, row.registeredOn]),
    );

    const eligibleSwimmers = swimmerIds.length === 0
      ? []
      : await db
          .select({
            id: swimmers.id,
            firstName: swimmers.firstName,
            lastName: swimmers.lastName,
            birthDate: swimmers.birthDate,
            sex: swimmers.sex,
          })
          .from(swimmers)
          .where(and(isActiveSwimmer, inArray(swimmers.id, swimmerIds)));

    const pbs = await fetchPbs(eligibleSwimmers.map((swimmer) => swimmer.id));

    const swimmerMap = new Map(eligibleSwimmers.map((swimmer) => [swimmer.id, swimmer]));

    // Age group is resolved here; birthDate and id never travel past this point.
    const rawRows = pbs.flatMap((pb) => {
      const swimmer = swimmerMap.get(pb.swimmerId);
      if (!swimmer) return [];
      const ageDate = registeredOnMap.get(swimmer.id);
      if (!ageDate) return [];
      const ageGroup = ageToGroup(calculateAge(swimmer.birthDate, ageDate));
      if (!ageGroup) return [];
      return [{
        firstName: swimmer.firstName,
        lastName: swimmer.lastName,
        sex: swimmer.sex,
        ageGroup,
        eventDistance: pb.eventDistance,
        eventStroke: pb.eventStroke,
        course: pb.course,
        timeHundredths: pb.timeHundredths,
      }];
    });

    const filtered = applyFilters(rawRows, query);
    const ranked = assignRanks(filtered);

    const rows: CoachBoardRow[] = ranked.map((row) => ({
      firstName: row.firstName,
      lastName: row.lastName,
      ageGroup: row.ageGroup,
      sex: row.sex,
      time: formatSwimTime(row.timeHundredths),
      eventDistance: row.eventDistance,
      eventStroke: row.eventStroke,
      course: row.course,
      rank: row.rank,
    }));

    const body: CoachBoardResponse = { rows };
    res.json(body);
  }),
);

// ── Master board ───────────────────────────────────────────────────────────────
// Eligibility: all active swimmers regardless of league registration.
// See ADR 023.

coachLeaderboardRouter.get(
  "/leaderboard/master",
  validate({ query: LeaderboardQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as LeaderboardQuery;
    const today = todayLA();

    const { ageGroups: usaAgeGroups, standards: allStandards } = await loadStandardsForSet(
      "usa-swimming",
      today,
    );

    if (allStandards.length === 0) {
      const body: CoachMasterResponse = { standardsAvailable: false, rows: [] };
      res.json(body);
      return;
    }

    const eligibleSwimmers = await db
      .select({
        id: swimmers.id,
        firstName: swimmers.firstName,
        lastName: swimmers.lastName,
        birthDate: swimmers.birthDate,
        sex: swimmers.sex,
      })
      .from(swimmers)
      .where(isActiveSwimmer);

    const pbs = await fetchPbs(eligibleSwimmers.map((swimmer) => swimmer.id));

    const swimmerMap = new Map(eligibleSwimmers.map((swimmer) => [swimmer.id, swimmer]));

    // Age group and standard are resolved here; birthDate and id never travel
    // past this point. Display uses the legacy 6-bucket age group; standards
    // match against the USA Swimming age bracket.
    const rawRows = pbs.flatMap((pb) => {
      const swimmer = swimmerMap.get(pb.swimmerId);
      if (!swimmer) return [];
      const ageGroup = ageToGroup(calculateAge(swimmer.birthDate, today));
      if (!ageGroup) return [];
      const usaKey = ageGroupKeyFor(swimmer.birthDate, today, usaAgeGroups);
      if (usaKey === null) return [];
      const standard = highestStandard(pb, swimmer.sex, usaKey, allStandards);
      if (!standard) return [];
      return [{
        firstName: swimmer.firstName,
        lastName: swimmer.lastName,
        sex: swimmer.sex,
        ageGroup,
        eventDistance: pb.eventDistance,
        eventStroke: pb.eventStroke,
        course: pb.course,
        timeHundredths: pb.timeHundredths,
        standard,
      }];
    });

    const filtered = applyFilters(rawRows, query);
    const ranked = assignMasterRanks(filtered);

    const rows: CoachMasterRow[] = ranked.map((row) => ({
      firstName: row.firstName,
      lastName: row.lastName,
      ageGroup: row.ageGroup,
      sex: row.sex,
      time: formatSwimTime(row.timeHundredths),
      eventDistance: row.eventDistance,
      eventStroke: row.eventStroke,
      course: row.course,
      rank: row.rank,
      standard: row.standard as MotivationalStandardName,
    }));

    const body: CoachMasterResponse = { standardsAvailable: true, rows };
    res.json(body);
  }),
);
