import { describe, it, expect } from "vitest";
import {
  ageOnDate,
  ageGroupForSwimmer,
  agingUpSoon,
  cutsForLevelsSet,
  cutsForQualifyingSet,
  focusEventsForSwimmer,
  reachedCutIndex,
  type AgeGroup,
  type CutLookup,
  type CutLookupKey,
  type Level,
  type ResolvedSet,
} from "../lib/cuts";

// ── USA Swimming fixtures (real values from the committed 2024-28 CSV) ────────

const LEVEL_B: Level = { id: "lvl-b", name: "B", displayOrder: 1 };
const LEVEL_BB: Level = { id: "lvl-bb", name: "BB", displayOrder: 2 };
const LEVEL_A: Level = { id: "lvl-a", name: "A", displayOrder: 3 };
const LEVEL_AA: Level = { id: "lvl-aa", name: "AA", displayOrder: 4 };
const LEVEL_AAA: Level = { id: "lvl-aaa", name: "AAA", displayOrder: 5 };
const LEVEL_AAAA: Level = { id: "lvl-aaaa", name: "AAAA", displayOrder: 6 };

const AG_10U: AgeGroup = { id: "ag-10u", key: "10-under", label: "10 & under", minAge: null, maxAge: 10 };
const AG_11_12: AgeGroup = { id: "ag-11-12", key: "11-12", label: "11-12", minAge: 11, maxAge: 12 };
const AG_13_14: AgeGroup = { id: "ag-13-14", key: "13-14", label: "13-14", minAge: 13, maxAge: 14 };
const AG_15_16: AgeGroup = { id: "ag-15-16", key: "15-16", label: "15-16", minAge: 15, maxAge: 16 };
const AG_17_18: AgeGroup = { id: "ag-17-18", key: "17-18", label: "17-18", minAge: 17, maxAge: 18 };

const USA_SET: ResolvedSet = {
  id: "set-usa",
  key: "usa-swimming",
  kind: "levels",
  levels: [LEVEL_B, LEVEL_BB, LEVEL_A, LEVEL_AA, LEVEL_AAA, LEVEL_AAAA],
  ageGroups: [AG_10U, AG_11_12, AG_13_14, AG_15_16, AG_17_18],
};

// Simulates a qualifying set (e.g. SCS WAG). One level.
const LEVEL_WAG: Level = { id: "lvl-wag", name: "WAG", displayOrder: 1 };
const QUAL_SET: ResolvedSet = {
  id: "set-scs-wag",
  key: "scs-wag",
  kind: "qualifying",
  levels: [LEVEL_WAG],
  ageGroups: [AG_11_12, AG_13_14],
};

function keyOf(k: CutLookupKey): string {
  return `${k.ageGroupId}|${k.eventDistance}|${k.eventStroke}|${k.course}|${k.sex}|${k.levelId}`;
}

function makeLookup(entries: Array<CutLookupKey & { cutHundredths: number }>): CutLookup {
  const map = new Map<string, number>();
  for (const entry of entries) {
    const { cutHundredths, ...key } = entry;
    map.set(keyOf(key), cutHundredths);
  }
  return {
    get: (key) => map.get(keyOf(key)),
  };
}

// ── ageOnDate ────────────────────────────────────────────────────────────────

describe("ageOnDate", () => {
  it("returns full years when birthday has passed", () => {
    expect(ageOnDate("2013-03-10", "2026-06-15")).toBe(13);
  });

  it("returns one less when birthday has not yet occurred this year", () => {
    expect(ageOnDate("2013-08-10", "2026-06-15")).toBe(12);
  });

  it("birthday on the given date counts as the new age", () => {
    expect(ageOnDate("2013-06-15", "2026-06-15")).toBe(13);
  });

  it("leap-day birthday: counts as aged up on Feb 28 in non-leap year? no, Mar 1", () => {
    expect(ageOnDate("2008-02-29", "2026-02-28")).toBe(17);
    expect(ageOnDate("2008-02-29", "2026-03-01")).toBe(18);
  });

  it("leap-day birthday in a leap year: counts on Feb 29", () => {
    expect(ageOnDate("2008-02-29", "2028-02-29")).toBe(20);
  });
});

// ── ageGroupForSwimmer ────────────────────────────────────────────────────────

describe("ageGroupForSwimmer", () => {
  it("picks the bracket containing the swimmer's age on the meet's first day", () => {
    // Born 2013-03-10, meet starts 2026-06-15 → age 13 → 13-14 bracket.
    const group = ageGroupForSwimmer("2013-03-10", "2026-06-15", USA_SET);
    expect(group?.key).toBe("13-14");
  });

  it("uses age on the meet's first day even if the swimmer ages up during the meet", () => {
    // Born 2014-06-20, meet starts 2026-06-15 (age 11), ends 2026-06-25 (age 12).
    // Standards fix the bracket at the start date.
    const group = ageGroupForSwimmer("2014-06-20", "2026-06-15", USA_SET);
    expect(group?.key).toBe("11-12");
  });

  it("birthday on the meet's first day → counts as the older bracket", () => {
    // Turns 11 exactly on 2026-06-15.
    const group = ageGroupForSwimmer("2015-06-15", "2026-06-15", USA_SET);
    expect(group?.key).toBe("11-12");
  });

  it("leap-day birthday with meet on Feb 28 in non-leap year → still younger", () => {
    // Born 2015-02-29 (leap). On 2026-02-28 they are still 10 → 10-under.
    const group = ageGroupForSwimmer("2015-02-29", "2026-02-28", USA_SET);
    expect(group?.key).toBe("10-under");
  });

  it("leap-day birthday with meet on Mar 1 in non-leap year → aged up", () => {
    const group = ageGroupForSwimmer("2015-02-29", "2026-03-01", USA_SET);
    expect(group?.key).toBe("11-12");
  });

  it("10-under lower bound: any age 10 or under matches (minAge is null)", () => {
    // Born 2020-01-01, meet 2026-06-15 → age 6, still 10-under.
    expect(ageGroupForSwimmer("2020-01-01", "2026-06-15", USA_SET)?.key).toBe("10-under");
  });

  it("returns null when the swimmer is older than every bracket", () => {
    // Born 2005-01-01, meet 2026-06-15 → age 21 → no USA bracket.
    expect(ageGroupForSwimmer("2005-01-01", "2026-06-15", USA_SET)).toBeNull();
  });
});

// ── cutsForLevelsSet ─────────────────────────────────────────────────────────

describe("cutsForLevelsSet", () => {
  // 10 & under girls 50 FR SCY (real USA 2024-28 cuts in hundredths).
  const USA_50FR_10U_F = [
    { level: LEVEL_B, cutHundredths: 3979 },
    { level: LEVEL_BB, cutHundredths: 3599 },
    { level: LEVEL_A, cutHundredths: 3209 },
    { level: LEVEL_AA, cutHundredths: 3089 },
    { level: LEVEL_AAA, cutHundredths: 2959 },
    { level: LEVEL_AAAA, cutHundredths: 2829 },
  ];
  const cuts = makeLookup(
    USA_50FR_10U_F.map((row) => ({
      ageGroupId: AG_10U.id,
      eventDistance: 50,
      eventStroke: "free" as const,
      course: "scy" as const,
      sex: "female" as const,
      levelId: row.level.id,
      cutHundredths: row.cutHundredths,
    })),
  );

  const baseInput = {
    ageGroup: AG_10U,
    eventDistance: 50,
    eventStroke: "free" as const,
    course: "scy" as const,
    sex: "female" as const,
    set: USA_SET,
    cuts,
  };

  it("happy path: pb between BB (35.99) and A (32.09) → reached BB, next A", () => {
    const result = cutsForLevelsSet({ ...baseInput, pbHundredths: 3400 });
    expect(result.reached?.name).toBe("BB");
    expect(result.next?.level.name).toBe("A");
    expect(result.next?.cutHundredths).toBe(3209);
    expect(result.next?.secondsAway).toBeCloseTo(1.91, 2);
    expect(result.next?.percentAway).toBeCloseTo(((3400 - 3209) / 3400) * 100, 5);
  });

  it("boundary: time exactly equal to the A cut counts as making A", () => {
    const result = cutsForLevelsSet({ ...baseInput, pbHundredths: 3209 });
    expect(result.reached?.name).toBe("A");
    expect(result.next?.level.name).toBe("AA");
  });

  it("boundary: pb faster than AAAA → reached AAAA, no next cut", () => {
    const result = cutsForLevelsSet({ ...baseInput, pbHundredths: 2500 });
    expect(result.reached?.name).toBe("AAAA");
    expect(result.next).toBeNull();
  });

  it("boundary: pb slower than B → reached null, next B", () => {
    const result = cutsForLevelsSet({ ...baseInput, pbHundredths: 4500 });
    expect(result.reached).toBeNull();
    expect(result.next?.level.name).toBe("B");
    expect(result.next?.secondsAway).toBeCloseTo((4500 - 3979) / 100, 5);
  });

  it("null case: no cuts for this (event, age group) → reached null, next null", () => {
    // 10-under doesn't swim 400 IM in USA Swimming.
    const emptyCuts = makeLookup([]);
    const result = cutsForLevelsSet({
      ...baseInput,
      pbHundredths: 30000,
      eventDistance: 400,
      eventStroke: "im",
      cuts: emptyCuts,
    });
    expect(result.reached).toBeNull();
    expect(result.next).toBeNull();
  });

  it("works with unsorted level list (sorts by displayOrder)", () => {
    const shuffledSet: ResolvedSet = {
      ...USA_SET,
      levels: [LEVEL_AAAA, LEVEL_B, LEVEL_AA, LEVEL_BB, LEVEL_AAA, LEVEL_A],
    };
    const result = cutsForLevelsSet({
      ...baseInput,
      set: shuffledSet,
      pbHundredths: 3400,
    });
    expect(result.reached?.name).toBe("BB");
    expect(result.next?.level.name).toBe("A");
  });
});

// ── cutsForQualifyingSet ─────────────────────────────────────────────────────

describe("cutsForQualifyingSet", () => {
  const cuts = makeLookup([
    {
      ageGroupId: AG_11_12.id,
      eventDistance: 50,
      eventStroke: "free",
      course: "scy",
      sex: "female",
      levelId: LEVEL_WAG.id,
      cutHundredths: 3000,
    },
  ]);

  const baseInput = {
    ageGroup: AG_11_12,
    eventDistance: 50,
    eventStroke: "free" as const,
    course: "scy" as const,
    sex: "female" as const,
    set: QUAL_SET,
    cuts,
  };

  it("happy path: pb slower than cut → not qualified, gap reported", () => {
    const result = cutsForQualifyingSet({ ...baseInput, pbHundredths: 3200 });
    expect(result.qualified).toBe(false);
    expect(result.cut?.cutHundredths).toBe(3000);
    expect(result.secondsAway).toBeCloseTo(2, 5);
    expect(result.percentAway).toBeCloseTo(((3200 - 3000) / 3200) * 100, 5);
  });

  it("boundary: pb exactly equal to the cut counts as qualified", () => {
    const result = cutsForQualifyingSet({ ...baseInput, pbHundredths: 3000 });
    expect(result.qualified).toBe(true);
    expect(result.secondsAway).toBeNull();
    expect(result.percentAway).toBeNull();
  });

  it("happy path: pb faster than cut → qualified, no gap", () => {
    const result = cutsForQualifyingSet({ ...baseInput, pbHundredths: 2800 });
    expect(result.qualified).toBe(true);
    expect(result.secondsAway).toBeNull();
    expect(result.percentAway).toBeNull();
  });

  it("null case: no cut for this event/age group → not qualified, all null", () => {
    const result = cutsForQualifyingSet({
      ...baseInput,
      eventDistance: 400,
      eventStroke: "im",
      pbHundredths: 30000,
    });
    expect(result.cut).toBeNull();
    expect(result.qualified).toBe(false);
    expect(result.secondsAway).toBeNull();
    expect(result.percentAway).toBeNull();
  });
});

// ── focusEventsForSwimmer ────────────────────────────────────────────────────

describe("focusEventsForSwimmer", () => {
  // 11-12 boys 100 BK SCY USA Swimming cuts (real 2024-28 values).
  const USA_100BK_1112_M = [
    { level: LEVEL_B, cutHundredths: 8219 },
    { level: LEVEL_BB, cutHundredths: 7569 },
    { level: LEVEL_A, cutHundredths: 6929 },
    { level: LEVEL_AA, cutHundredths: 6599 },
    { level: LEVEL_AAA, cutHundredths: 6279 },
    { level: LEVEL_AAAA, cutHundredths: 5949 },
  ];
  // 11-12 boys 50 FR SCY (10-under boys values as a stand-in: close enough shape).
  const USA_50FR_1112_M = [
    { level: LEVEL_B, cutHundredths: 3600 },
    { level: LEVEL_BB, cutHundredths: 3300 },
    { level: LEVEL_A, cutHundredths: 3000 },
    { level: LEVEL_AA, cutHundredths: 2900 },
    { level: LEVEL_AAA, cutHundredths: 2800 },
    { level: LEVEL_AAAA, cutHundredths: 2700 },
  ];

  const usaCuts = makeLookup([
    ...USA_100BK_1112_M.map((row) => ({
      ageGroupId: AG_11_12.id,
      eventDistance: 100,
      eventStroke: "back" as const,
      course: "scy" as const,
      sex: "male" as const,
      levelId: row.level.id,
      cutHundredths: row.cutHundredths,
    })),
    ...USA_50FR_1112_M.map((row) => ({
      ageGroupId: AG_11_12.id,
      eventDistance: 50,
      eventStroke: "free" as const,
      course: "scy" as const,
      sex: "male" as const,
      levelId: row.level.id,
      cutHundredths: row.cutHundredths,
    })),
  ]);

  const swimmer = { sex: "male" as const, birthDate: "2014-03-10" }; // age 12 on meet start
  const meetStartDate = "2026-06-15";

  it("ranks next-cut gaps by percent ascending and takes top N", () => {
    const pbs = [
      { eventDistance: 100, eventStroke: "back" as const, course: "scy" as const, pbHundredths: 7000 }, // BB, next A (7000 vs 6929 → 1.01%)
      { eventDistance: 50, eventStroke: "free" as const, course: "scy" as const, pbHundredths: 3400 }, // B, next BB (3400 vs 3300 → 2.94%)
    ];
    const result = focusEventsForSwimmer({
      pbsByEvent: pbs,
      swimmer,
      meetStartDate,
      sets: [USA_SET],
      cutsBySet: new Map([[USA_SET.id, usaCuts]]),
    });
    expect(result).toHaveLength(2);
    expect(result[0]?.eventDistance).toBe(100);
    expect(result[0]?.label).toMatch(/^0\.71 s to A$/);
    expect(result[1]?.eventDistance).toBe(50);
    expect(result[1]?.label).toMatch(/^1\.00 s to BB$/);
  });

  it("ties on percent are broken by shorter event distance", () => {
    // Build two events where percentAway is identical by construction.
    // 50 FR with pb 3300.0001 ≈ cut 3300 (BB) → next A (gap 300/3300 = 9.09%)
    // 100 BK with pb 8219.0001 ≈ cut 8219 (B is top of nothing) -- construct differently.
    // Easier: fabricate equal-percent via cut lookup: use identical cut shapes.
    const sameCuts = makeLookup([
      {
        ageGroupId: AG_11_12.id,
        eventDistance: 50,
        eventStroke: "free",
        course: "scy",
        sex: "male",
        levelId: LEVEL_BB.id,
        cutHundredths: 3000,
      },
      {
        ageGroupId: AG_11_12.id,
        eventDistance: 100,
        eventStroke: "free",
        course: "scy",
        sex: "male",
        levelId: LEVEL_BB.id,
        cutHundredths: 6000,
      },
    ]);
    const pbs = [
      { eventDistance: 100, eventStroke: "free" as const, course: "scy" as const, pbHundredths: 6600 },
      { eventDistance: 50, eventStroke: "free" as const, course: "scy" as const, pbHundredths: 3300 },
    ];
    const result = focusEventsForSwimmer({
      pbsByEvent: pbs,
      swimmer,
      meetStartDate,
      sets: [USA_SET],
      cutsBySet: new Map([[USA_SET.id, sameCuts]]),
    });
    expect(result.map((entry) => entry.eventDistance)).toEqual([50, 100]);
    expect(result[0]?.percentAway).toBeCloseTo(result[1]!.percentAway, 5);
  });

  it("skips events for sets where the swimmer is outside every bracket", () => {
    // Adult swimmer: no USA bracket matches.
    const adult = { sex: "female" as const, birthDate: "1990-01-01" };
    const result = focusEventsForSwimmer({
      pbsByEvent: [
        { eventDistance: 50, eventStroke: "free", course: "scy", pbHundredths: 3400 },
      ],
      swimmer: adult,
      meetStartDate,
      sets: [USA_SET],
      cutsBySet: new Map([[USA_SET.id, usaCuts]]),
    });
    expect(result).toEqual([]);
  });

  it("skips events where the swimmer has already reached the top (no next cut)", () => {
    const result = focusEventsForSwimmer({
      pbsByEvent: [
        { eventDistance: 100, eventStroke: "back", course: "scy", pbHundredths: 5000 }, // faster than AAAA
      ],
      swimmer,
      meetStartDate,
      sets: [USA_SET],
      cutsBySet: new Map([[USA_SET.id, usaCuts]]),
    });
    expect(result).toEqual([]);
  });

  it("mixes levels and qualifying sets: already-qualified events are skipped for the qualifying set", () => {
    const qualCuts = makeLookup([
      {
        ageGroupId: AG_11_12.id,
        eventDistance: 100,
        eventStroke: "back",
        course: "scy",
        sex: "male",
        levelId: LEVEL_WAG.id,
        cutHundredths: 7100, // swimmer PB 7000 → already qualified (skipped)
      },
      {
        ageGroupId: AG_11_12.id,
        eventDistance: 50,
        eventStroke: "free",
        course: "scy",
        sex: "male",
        levelId: LEVEL_WAG.id,
        cutHundredths: 3200, // swimmer PB 3400 → not qualified (gap)
      },
    ]);
    const result = focusEventsForSwimmer({
      pbsByEvent: [
        { eventDistance: 100, eventStroke: "back", course: "scy", pbHundredths: 7000 },
        { eventDistance: 50, eventStroke: "free", course: "scy", pbHundredths: 3400 },
      ],
      swimmer,
      meetStartDate,
      sets: [QUAL_SET],
      cutsBySet: new Map([[QUAL_SET.id, qualCuts]]),
    });
    expect(result).toHaveLength(1);
    expect(result[0]?.eventDistance).toBe(50);
    expect(result[0]?.label).toBe("2.00 s to WAG");
  });

  it("returns empty when the set has no cuts defined for any of the swimmer's events", () => {
    const emptyLookup = makeLookup([]);
    const result = focusEventsForSwimmer({
      pbsByEvent: [
        { eventDistance: 100, eventStroke: "back", course: "scy", pbHundredths: 7000 },
        { eventDistance: 50, eventStroke: "free", course: "scy", pbHundredths: 3400 },
      ],
      swimmer,
      meetStartDate,
      sets: [USA_SET],
      cutsBySet: new Map([[USA_SET.id, emptyLookup]]),
    });
    expect(result).toEqual([]);
  });

  it("returns empty when every pb-by-event has no matching cut for its stroke/course", () => {
    // Lookup only knows about 100 back scy; swimmer's PBs are elsewhere.
    const sparseLookup = makeLookup([
      {
        ageGroupId: AG_11_12.id,
        eventDistance: 100,
        eventStroke: "back",
        course: "scy",
        sex: "male",
        levelId: LEVEL_B.id,
        cutHundredths: 8000,
      },
    ]);
    const result = focusEventsForSwimmer({
      pbsByEvent: [
        { eventDistance: 100, eventStroke: "free", course: "scy", pbHundredths: 7000 },
        { eventDistance: 50, eventStroke: "fly", course: "lcm", pbHundredths: 4000 },
      ],
      swimmer,
      meetStartDate,
      sets: [USA_SET],
      cutsBySet: new Map([[USA_SET.id, sparseLookup]]),
    });
    expect(result).toEqual([]);
  });

  it("pure qualifying set: returns only the not-yet-qualified events, ranked by gap", () => {
    // Two qualifying cuts; swimmer qualifies the first, is close on the
    // second, further on the third. Only the un-qualified ones come back.
    const qualCuts = makeLookup([
      {
        ageGroupId: AG_11_12.id,
        eventDistance: 100,
        eventStroke: "back",
        course: "scy",
        sex: "male",
        levelId: LEVEL_WAG.id,
        cutHundredths: 7100, // swimmer pb 7000 → qualified
      },
      {
        ageGroupId: AG_11_12.id,
        eventDistance: 50,
        eventStroke: "free",
        course: "scy",
        sex: "male",
        levelId: LEVEL_WAG.id,
        cutHundredths: 3200, // swimmer pb 3400 → 2.00 s away
      },
      {
        ageGroupId: AG_11_12.id,
        eventDistance: 100,
        eventStroke: "free",
        course: "scy",
        sex: "male",
        levelId: LEVEL_WAG.id,
        cutHundredths: 6000, // swimmer pb 7200 → 12.00 s away
      },
    ]);
    const result = focusEventsForSwimmer({
      pbsByEvent: [
        { eventDistance: 100, eventStroke: "back", course: "scy", pbHundredths: 7000 },
        { eventDistance: 50, eventStroke: "free", course: "scy", pbHundredths: 3400 },
        { eventDistance: 100, eventStroke: "free", course: "scy", pbHundredths: 7200 },
      ],
      swimmer,
      meetStartDate,
      sets: [QUAL_SET],
      cutsBySet: new Map([[QUAL_SET.id, qualCuts]]),
    });
    // 100 back is skipped (qualified). 50 free (2.00/3400 = 0.059%) ranks
    // ahead of 100 free (12.00/7200 = 0.167%).
    expect(result.map((entry) => entry.eventDistance)).toEqual([50, 100]);
    expect(result[0]?.label).toBe("2.00 s to WAG");
    expect(result[1]?.label).toBe("12.00 s to WAG");
  });

  it("caps result length at N (default 3)", () => {
    const cutsN = makeLookup([
      {
        ageGroupId: AG_11_12.id,
        eventDistance: 50,
        eventStroke: "free",
        course: "scy",
        sex: "male",
        levelId: LEVEL_B.id,
        cutHundredths: 3400,
      },
      {
        ageGroupId: AG_11_12.id,
        eventDistance: 100,
        eventStroke: "free",
        course: "scy",
        sex: "male",
        levelId: LEVEL_B.id,
        cutHundredths: 7000,
      },
      {
        ageGroupId: AG_11_12.id,
        eventDistance: 200,
        eventStroke: "free",
        course: "scy",
        sex: "male",
        levelId: LEVEL_B.id,
        cutHundredths: 14000,
      },
      {
        ageGroupId: AG_11_12.id,
        eventDistance: 500,
        eventStroke: "free",
        course: "scy",
        sex: "male",
        levelId: LEVEL_B.id,
        cutHundredths: 40000,
      },
    ]);
    const pbs = [
      { eventDistance: 50, eventStroke: "free" as const, course: "scy" as const, pbHundredths: 3500 },
      { eventDistance: 100, eventStroke: "free" as const, course: "scy" as const, pbHundredths: 7200 },
      { eventDistance: 200, eventStroke: "free" as const, course: "scy" as const, pbHundredths: 14400 },
      { eventDistance: 500, eventStroke: "free" as const, course: "scy" as const, pbHundredths: 41000 },
    ];
    expect(
      focusEventsForSwimmer({
        pbsByEvent: pbs,
        swimmer,
        meetStartDate,
        sets: [USA_SET],
        cutsBySet: new Map([[USA_SET.id, cutsN]]),
      }),
    ).toHaveLength(3);
    expect(
      focusEventsForSwimmer({
        pbsByEvent: pbs,
        swimmer,
        meetStartDate,
        sets: [USA_SET],
        cutsBySet: new Map([[USA_SET.id, cutsN]]),
        n: 2,
      }),
    ).toHaveLength(2);
  });
});

// ── agingUpSoon ──────────────────────────────────────────────────────────────

describe("agingUpSoon", () => {
  const today = "2026-06-15";

  it("happy path: swimmer whose birthday is 30 days out and crosses a bracket is returned", () => {
    // Born 2015-07-10, today 2026-06-15: age 10 (10-under).
    // Birthday 2026-07-10 is 25 days out: turns 11 → 11-12.
    const result = agingUpSoon({
      swimmers: [{ id: "s1", birthDate: "2015-07-10" }],
      set: USA_SET,
      today,
    });
    expect(result).toEqual([
      { swimmerId: "s1", current: AG_10U, next: AG_11_12, birthday: "2026-07-10" },
    ]);
  });

  it("boundary: birthday exactly on day N (windowDays=60, birthday = today+60) → included", () => {
    // today+60 = 2026-08-14. Born 2015-08-14 → turns 11 on day 60.
    const result = agingUpSoon({
      swimmers: [{ id: "s1", birthDate: "2015-08-14" }],
      set: USA_SET,
      today,
      windowDays: 60,
    });
    expect(result).toHaveLength(1);
    expect(result[0]?.birthday).toBe("2026-08-14");
  });

  it("boundary: birthday one day past the window → excluded", () => {
    // today+60 = 2026-08-14. Born 2015-08-15 → turns 11 on day 61.
    const result = agingUpSoon({
      swimmers: [{ id: "s1", birthDate: "2015-08-15" }],
      set: USA_SET,
      today,
      windowDays: 60,
    });
    expect(result).toEqual([]);
  });

  it("birthday within window but no bracket change (age 11 → 12 stays 11-12)", () => {
    // Born 2014-07-10: today age 11 (11-12). Birthday 2026-07-10: turns 12 (still 11-12).
    const result = agingUpSoon({
      swimmers: [{ id: "s1", birthDate: "2014-07-10" }],
      set: USA_SET,
      today,
    });
    expect(result).toEqual([]);
  });

  it("leap-day birthday in non-leap year: aging-up date reports as Mar 1", () => {
    // Today 2027-01-15, window 60 → ends 2027-03-16.
    // Born 2016-02-29 (leap year baby). Today age 10; "turns 11" on 2027-03-01 (non-leap).
    const result = agingUpSoon({
      swimmers: [{ id: "s1", birthDate: "2016-02-29" }],
      set: USA_SET,
      today: "2027-01-15",
      windowDays: 60,
    });
    expect(result).toHaveLength(1);
    expect(result[0]?.current.key).toBe("10-under");
    expect(result[0]?.next.key).toBe("11-12");
    expect(result[0]?.birthday).toBe("2027-03-01");
  });

  it("null case: swimmer older than every bracket is skipped", () => {
    // Adult: age 36, no current bracket, so skip entirely.
    const result = agingUpSoon({
      swimmers: [{ id: "s1", birthDate: "1990-06-20" }],
      set: USA_SET,
      today,
    });
    expect(result).toEqual([]);
  });

  it("null case: swimmer aging out of the final bracket (18 → 19) is skipped (no next group)", () => {
    // Born 2008-07-10: today age 17 (17-18). Birthday 2026-07-10 → turns 18 (still 17-18).
    // Try one that actually ages out: born 2008-07-10 and today 2027-06-15 → age 18 → turns 19, out.
    const result = agingUpSoon({
      swimmers: [{ id: "s1", birthDate: "2008-07-10" }],
      set: USA_SET,
      today: "2027-06-15",
    });
    expect(result).toEqual([]);
  });

  it("returns multiple swimmers that each cross a bracket", () => {
    const result = agingUpSoon({
      swimmers: [
        { id: "a", birthDate: "2015-07-10" }, // 10 → 11
        { id: "b", birthDate: "2013-07-10" }, // 12 → 13 (crosses 11-12 → 13-14)
        { id: "c", birthDate: "2014-07-10" }, // 11 → 12 (no change)
      ],
      set: USA_SET,
      today,
    });
    expect(result.map((entry) => entry.swimmerId).sort()).toEqual(["a", "b"]);
  });
});

// ── ISL qualifying set (9-10 50 FR, real cut = 39.00) ────────────────────────

describe("ISL qualifying set (9-10 50 FR = 39.00)", () => {
  const ISL_LEVEL: Level = { id: "lvl-isl", name: "ISL Champs", displayOrder: 1 };
  const AG_ISL_9_10: AgeGroup = {
    id: "ag-isl-9-10",
    key: "9-10",
    label: "9-10",
    minAge: 9,
    maxAge: 10,
  };
  const ISL_SET: ResolvedSet = {
    id: "set-isl",
    key: "isl",
    kind: "qualifying",
    levels: [ISL_LEVEL],
    ageGroups: [AG_ISL_9_10],
  };
  const cuts = makeLookup([
    {
      ageGroupId: AG_ISL_9_10.id,
      eventDistance: 50,
      eventStroke: "free",
      course: "scy",
      sex: "female",
      levelId: ISL_LEVEL.id,
      cutHundredths: 3900,
    },
  ]);
  const baseInput = {
    ageGroup: AG_ISL_9_10,
    eventDistance: 50,
    eventStroke: "free" as const,
    course: "scy" as const,
    sex: "female" as const,
    set: ISL_SET,
    cuts,
  };

  it("pb 38.90 → qualified for ISL 9-10 50 FR", () => {
    const result = cutsForQualifyingSet({ ...baseInput, pbHundredths: 3890 });
    expect(result.qualified).toBe(true);
    expect(result.cut?.cutHundredths).toBe(3900);
    expect(result.secondsAway).toBeNull();
  });

  it("pb 39.10 → not qualified, 0.10 s away", () => {
    const result = cutsForQualifyingSet({ ...baseInput, pbHundredths: 3910 });
    expect(result.qualified).toBe(false);
    expect(result.secondsAway).toBeCloseTo(0.1, 5);
  });
});

describe("reachedCutIndex", () => {
  const ladder = [{ cutHundredths: 2400 }, { cutHundredths: 2200 }, { cutHundredths: 2000 }];

  it("finds the fastest cut a time makes, counting an exact match", () => {
    expect(reachedCutIndex(ladder, 2500)).toBe(-1);
    expect(reachedCutIndex(ladder, 2400)).toBe(0);
    expect(reachedCutIndex(ladder, 2150)).toBe(1);
    expect(reachedCutIndex(ladder, 1900)).toBe(2);
  });

  it("finds none when the event has no cuts", () => {
    expect(reachedCutIndex([], 2000)).toBe(-1);
  });
});
