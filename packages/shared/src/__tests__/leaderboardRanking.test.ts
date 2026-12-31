import { describe, expect, it } from "vitest";

import {
  lanePosition,
  laneFlagPosition,
  rankLeaderboardSwims,
  type LeaderboardCut,
} from "../index";

const YOUNG_CUTS: LeaderboardCut[] = [
  { name: "B", cutHundredths: 5000 },
  { name: "BB", cutHundredths: 4500 },
  { name: "A", cutHundredths: 4000 },
  { name: "AA", cutHundredths: 3800 },
  { name: "AAA", cutHundredths: 3600 },
  { name: "AAAA", cutHundredths: 3400 },
];
const OLDER_CUTS = YOUNG_CUTS.map((cut) => ({
  ...cut,
  cutHundredths: cut.cutHundredths - 1200,
}));

function swim(
  name: string,
  timeHundredths: number,
  cuts: LeaderboardCut[] = YOUNG_CUTS,
) {
  return { name, timeHundredths, cuts };
}

describe("rankLeaderboardSwims by cuts", () => {
  it("ranks a slower swimmer first when they reached a higher cut for their own age", () => {
    const ranked = rankLeaderboardSwims("cuts", [
      swim("older A", 2790, OLDER_CUTS),
      swim("younger AAA", 3550),
    ]);
    expect(ranked.map(({ name, rank, cut }) => [name, rank, cut])).toEqual([
      ["younger AAA", 1, "AAA"],
      ["older A", 2, "A"],
    ]);
  });

  it("breaks a shared cut by percent past it, not by time", () => {
    const ranked = rankLeaderboardSwims("cuts", [
      swim("older, 0.4% past", 2590, OLDER_CUTS),
      swim("younger, 1% past", 3762),
    ]);
    expect(ranked.map(({ name }) => name)).toEqual([
      "younger, 1% past",
      "older, 0.4% past",
    ]);
    expect(ranked[0]!.percentPastCut).toBeCloseTo(1);
  });

  it("puts swimmers below B last, closest to B first", () => {
    const ranked = rankLeaderboardSwims("cuts", [
      swim("far", 6000),
      swim("near", 5100),
      swim("B", 5000),
    ]);
    expect(ranked.map(({ name }) => name)).toEqual(["B", "near", "far"]);
    expect(ranked[1]).toMatchObject({
      cut: null,
      percentPastCut: null,
      percentToFirstCut: 2,
    });
  });

  it("leaves out swims with no published cuts", () => {
    expect(rankLeaderboardSwims("cuts", [swim("25 free", 1800, [])])).toEqual(
      [],
    );
  });
});

describe("rankLeaderboardSwims by time", () => {
  it("ranks fastest first and skips a rank after a tie", () => {
    const ranked = rankLeaderboardSwims("time", [
      swim("third", 4000, []),
      swim("tied one", 3500, []),
      swim("tied two", 3500, []),
    ]);
    expect(ranked.map(({ name, rank }) => [name, rank])).toEqual([
      ["tied one", 1],
      ["tied two", 1],
      ["third", 3],
    ]);
  });
});

describe("lanePosition", () => {
  const base = { leaderHundredths: 3300, hasFlags: true } as const;

  it("puts a swimmer exactly on a cut at that flag", () => {
    for (const ranking of ["cuts", "time"] as const) {
      expect(
        lanePosition({ ...base, ranking, swim: swim("A", 4000) }),
      ).toBeCloseTo(laneFlagPosition(2));
    }
  });

  it.each(["cuts", "time"] as const)(
    "never puts a lower rank ahead (%s)",
    (ranking) => {
      const times = Array.from({ length: 80 }, (_, index) => 3000 + index * 50);
      const positions = rankLeaderboardSwims(
        ranking,
        times.map((time) => swim(String(time), time)),
      ).map((ranked) => lanePosition({ ...base, ranking, swim: ranked }));
      expect(positions).toEqual(
        [...positions].sort((left, right) => right - left),
      );
      expect(Math.max(...positions)).toBeLessThanOrEqual(1);
      expect(Math.min(...positions)).toBeGreaterThan(0);
    },
  );

  it("measures against the leader when there are no flags", () => {
    const leader = lanePosition({
      ...base,
      hasFlags: false,
      ranking: "time",
      swim: swim("1", 3300, []),
    });
    const second = lanePosition({
      ...base,
      hasFlags: false,
      ranking: "time",
      swim: swim("2", 3500, []),
    });
    expect(second).toBeLessThan(leader);
  });
});
