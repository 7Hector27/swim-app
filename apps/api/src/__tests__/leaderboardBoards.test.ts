import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import pino from "pino";
import { MIN_SWIMMERS_PER_EVENT_LIST } from "@swim-app/shared";

const { mockGetUser, mockDbSelect, mockLoadBoards } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockDbSelect: vi.fn(),
  mockLoadBoards: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({
  supabase: { auth: { getUser: mockGetUser } },
}));
vi.mock("../db/client", () => ({ db: { select: mockDbSelect } }));
vi.mock("../lib/leaderboardBoards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/leaderboardBoards")>()),
  loadLeaderboardBoards: mockLoadBoards,
}));

import { createApp } from "../app";
import {
  buildLeaderboardBoards,
  type BoardData,
} from "../lib/leaderboardBoards";

const app = createApp(pino({ level: "silent" }));
const TODAY = "2026-12-30";
const LEVELS = ["B", "BB", "A", "AA", "AAA", "AAAA"] as const;

const AGE_GROUPS = [
  { id: "1", key: "10-under", minAge: null, maxAge: 10 },
  { id: "2", key: "11-12", minAge: 11, maxAge: 12 },
  { id: "3", key: "15-16", minAge: 15, maxAge: 16 },
  { id: "4", key: "17-18", minAge: 17, maxAge: 18 },
];

function cutsFor(ageGroup: string, slowest: number): BoardData["standards"] {
  return LEVELS.map((standardName, index) => ({
    standardName,
    eventDistance: 50,
    eventStroke: "free",
    course: "scy",
    sex: "female",
    ageGroup,
    cutTimeHundredths: slowest - index * 200,
  }));
}

function boardData(
  people: Array<{
    birthDate: string;
    time: number;
    distance?: number;
    lastName?: string;
  }>,
  registration: {
    league: "club" | "summer_league";
    year: number;
  } | null = null,
): BoardData {
  return {
    today: TODAY,
    ageGroups: AGE_GROUPS,
    standards: [
      ...cutsFor("10-under", 4500),
      ...cutsFor("11-12", 3800),
      ...cutsFor("15-16", 3300),
      ...cutsFor("17-18", 3200),
    ],
    swimmers: people.map((person, index) => ({
      id: `swimmer-${index}`,
      firstName: `Name${index}`,
      lastName: person.lastName ?? "Surname",
      birthDate: person.birthDate,
      sex: "female",
    })),
    registrations: registration
      ? people.map((_person, index) => ({
          swimmerId: `swimmer-${index}`,
          league: registration.league,
          seasonStartYear: registration.year,
          registeredOn: `${registration.year}-05-01`,
        }))
      : [],
    bestSwims: people.map((person, index) => ({
      swimmerId: `swimmer-${index}`,
      eventDistance: person.distance ?? 50,
      eventStroke: "free",
      course: "scy",
      timeHundredths: person.time,
      meetName: "Winter Meet 2",
    })),
  };
}

function board(data: BoardData, id: "master" | "club" | "isl") {
  return buildLeaderboardBoards(data).find((built) => built.id === id)!;
}

const NINE = "2017-03-01";
const SIXTEEN = "2010-03-01";
const SEVENTEEN = "2009-03-01";

describe("buildLeaderboardBoards", () => {
  it("mixes ages on the Everyone board and ranks by each swimmer's own cuts", () => {
    const built = board(
      boardData([
        { birthDate: SIXTEEN, time: 3290 },
        { birthDate: NINE, time: 3890 },
        { birthDate: "2015-03-01", time: 3750 },
      ]),
      "master",
    );
    expect(built.lists).toHaveLength(1);
    expect(built.lists[0]!.group).toBeNull();
    expect(built.lists[0]!.rows.map((row) => row.firstName)).toEqual([
      "Name1",
      "Name2",
      "Name0",
    ]);
    expect(built.lists[0]!.rows[0]).toMatchObject({
      rank: 1,
      cut: "AA",
      ageGroup: "9-10",
    });
  });

  it("splits club boards by age group and ranks by time", () => {
    const data = boardData(
      [
        { birthDate: NINE, time: 4000 },
        { birthDate: NINE, time: 3900 },
        { birthDate: NINE, time: 4100 },
        { birthDate: SIXTEEN, time: 3000 },
      ],
      { league: "club", year: 2026 },
    );
    const built = board(data, "club");
    expect(built.lists).toHaveLength(1);
    expect(built.lists[0]).toMatchObject({
      group: { sex: "female", ageGroup: "9-10" },
      hasFlags: true,
    });
    expect(built.lists[0]!.rows.map((row) => row.time)).toEqual([
      "39.00",
      "40.00",
      "41.00",
    ]);
    expect(built.notPublic).toMatchObject([
      { boardId: "club", swimmerCount: 1, group: { ageGroup: "15-18" } },
    ]);
  });

  it("never lists fewer than the minimum, and reports the count without names", () => {
    const people = Array.from(
      { length: MIN_SWIMMERS_PER_EVENT_LIST - 1 },
      () => ({
        birthDate: NINE,
        time: 4000,
      }),
    );
    const built = board(boardData(people), "master");
    expect(built.lists).toEqual([]);
    expect(built.notPublic).toHaveLength(1);
    expect(JSON.stringify(built.notPublic)).not.toContain("Name");
  });

  it("drops the flags on 15-18, which spans two cut brackets, but keeps own cut tags", () => {
    const built = board(
      boardData(
        [
          { birthDate: SIXTEEN, time: 3250 },
          { birthDate: SEVENTEEN, time: 3250 },
          { birthDate: SEVENTEEN, time: 2900 },
        ],
        { league: "club", year: 2026 },
      ),
      "club",
    );
    expect(built.lists[0]!.hasFlags).toBe(false);
    expect(built.lists[0]!.rows.map((row) => row.cut)).toEqual([
      "BB",
      "B",
      null,
    ]);
  });

  it("keeps events with no cuts off Everyone but on club boards without flags", () => {
    const data = boardData(
      [1800, 1900, 2000].map((time) => ({
        birthDate: NINE,
        time,
        distance: 25,
      })),
      { league: "club", year: 2026 },
    );
    expect(board(data, "master")).toMatchObject({ lists: [], notPublic: [] });
    expect(board(data, "club").lists[0]).toMatchObject({
      eventDistance: 25,
      hasFlags: false,
    });
  });

  it("keeps last year's Seahawks board until the new year fills a list", () => {
    const people = [4000, 4100, 4200].map((time) => ({
      birthDate: NINE,
      time,
    }));
    const data = {
      ...boardData(people, { league: "summer_league", year: 2026 }),
      today: "2027-01-02",
    };
    data.registrations.push({
      swimmerId: "swimmer-0",
      league: "summer_league",
      seasonStartYear: 2027,
      registeredOn: "2027-01-01",
    });
    expect(board(data, "isl").lists[0]!.rows).toHaveLength(3);
  });

  it("does not carry last year over on the Club Swim board", () => {
    const people = [4000, 4100, 4200].map((time) => ({
      birthDate: NINE,
      time,
    }));
    expect(
      board(boardData(people, { league: "club", year: 2025 }), "club").lists,
    ).toEqual([]);
  });
});

describe("leaderboard board routes", () => {
  const boards = buildLeaderboardBoards(
    boardData([
      { birthDate: NINE, time: 4000, lastName: "Alvarez" },
      { birthDate: NINE, time: 4100, lastName: "Barnes" },
      { birthDate: NINE, time: 4200, lastName: "Castro" },
      { birthDate: NINE, time: 1800, distance: 100 },
    ]),
  );
  boards[1]!.notPublic.push({
    boardId: "club",
    course: "scy",
    eventDistance: 100,
    eventStroke: "free",
    group: { sex: "female", ageGroup: "9-10" },
    swimmerCount: 2,
  });

  function signInAs(role: "coach" | "parent") {
    const profile = {
      id: "aaaaaaaa-0000-0000-0000-000000000001",
      role,
      ageAttestedAt: new Date(),
      disabledAt: null,
    };
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: profile.id,
          email: "user@example.com",
          email_confirmed_at: "2026-10-26T17:00:00.000Z",
        },
      },
      error: null,
    });
    mockDbSelect.mockReturnValueOnce({
      from: vi
        .fn()
        .mockReturnValue({ where: vi.fn().mockResolvedValue([profile]) }),
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadBoards.mockResolvedValue(boards);
  });

  it("sends the public only the agreed fields", async () => {
    const res = await request(app).get("/leaderboard/boards");
    expect(res.status).toBe(200);
    expect(res.body.boards.map((entry: { id: string }) => entry.id)).toEqual([
      "master",
    ]);
    expect(Object.keys(res.body.boards[0].lists[0].rows[0]).sort()).toEqual(
      [
        "ageGroup",
        "cut",
        "firstName",
        "lanePosition",
        "lastInitial",
        "percentPastCut",
        "percentToFirstCut",
        "rank",
        "sex",
        "time",
      ].sort(),
    );
    const text = JSON.stringify(res.body);
    for (const hidden of [
      "Alvarez",
      "Winter Meet 2",
      "notPublic",
      "swimmerCount",
      "swimmer-0",
      NINE,
    ]) {
      expect(text).not.toContain(hidden);
    }
  });

  it("gives the coach meet names, ages and the lists that aren't public yet", async () => {
    signInAs("coach");
    const res = await request(app)
      .get("/coach/leaderboard/boards")
      .set("Authorization", "Bearer token");
    expect(res.status).toBe(200);
    expect(res.body.boards[0].lists[0].rows[0]).toMatchObject({
      age: 9,
      meetName: "Winter Meet 2",
    });
    expect(res.body.notPublic).toMatchObject([
      { boardId: "club", swimmerCount: 2 },
    ]);
  });

  it("refuses parents and signed-out visitors on the coach route", async () => {
    signInAs("parent");
    const parent = await request(app)
      .get("/coach/leaderboard/boards")
      .set("Authorization", "Bearer token");
    expect(parent.status).toBe(403);
    expect((await request(app).get("/coach/leaderboard/boards")).status).toBe(
      401,
    );
    expect(mockLoadBoards).not.toHaveBeenCalled();
  });
});
