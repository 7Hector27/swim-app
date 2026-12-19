import { describe, expect, it } from "vitest";

import { resolveDefaultPool, type ResolvablePool } from "../lib/resolveDefaultPool";

function pool(overrides: Partial<ResolvablePool> & { id: string }): ResolvablePool {
  return {
    id: overrides.id,
    isActive: overrides.isActive ?? true,
    isHomePool: overrides.isHomePool ?? false,
    isDefaultHomePool: overrides.isDefaultHomePool ?? false,
    priority: overrides.priority ?? 1,
    createdAt: overrides.createdAt ?? "2026-01-01T00:00:00.000Z",
  };
}

describe("resolveDefaultPool", () => {
  it("returns the top-priority active shared pool when nothing is closed", () => {
    const result = resolveDefaultPool({
      pools: [
        pool({ id: "egret", priority: 1 }),
        pool({ id: "swallows", priority: 2 }),
        pool({ id: "commons", priority: 3 }),
      ],
      oneOffClosures: [],
      yearlyClosures: [],
      forDateLA: "2026-07-15",
    });
    expect(result).toBe("egret");
  });

  it("skips a pool with a one-off closure covering the date", () => {
    const result = resolveDefaultPool({
      pools: [
        pool({ id: "egret", priority: 1 }),
        pool({ id: "swallows", priority: 2 }),
      ],
      oneOffClosures: [
        { locationId: "egret", startDate: "2026-07-10", endDate: "2026-07-20" },
      ],
      yearlyClosures: [],
      forDateLA: "2026-07-15",
    });
    expect(result).toBe("swallows");
  });

  it("skips a pool whose yearly closure covers the date", () => {
    const result = resolveDefaultPool({
      pools: [
        pool({ id: "egret", priority: 1 }),
        pool({ id: "swallows", priority: 2 }),
      ],
      oneOffClosures: [],
      yearlyClosures: [
        { locationId: "egret", startMonth: 11, startDay: 1, endMonth: 2, endDay: 28 },
      ],
      forDateLA: "2026-11-26",
    });
    expect(result).toBe("swallows");
  });

  it("skips hidden pools", () => {
    const result = resolveDefaultPool({
      pools: [
        pool({ id: "egret", priority: 1, isActive: false }),
        pool({ id: "swallows", priority: 2 }),
      ],
      oneOffClosures: [],
      yearlyClosures: [],
      forDateLA: "2026-07-15",
    });
    expect(result).toBe("swallows");
  });

  it("never picks a home pool, even if it has priority 0", () => {
    const result = resolveDefaultPool({
      pools: [
        pool({ id: "home", priority: 0, isHomePool: true }),
        pool({ id: "egret", priority: 1 }),
        pool({ id: "swallows", priority: 2 }),
      ],
      oneOffClosures: [],
      yearlyClosures: [],
      forDateLA: "2026-07-15",
    });
    expect(result).toBe("egret");
  });

  it("returns null when every shared pool is closed on the date", () => {
    const result = resolveDefaultPool({
      pools: [
        pool({ id: "egret", priority: 1 }),
        pool({ id: "swallows", priority: 2 }),
      ],
      oneOffClosures: [
        { locationId: "egret", startDate: "2026-07-10", endDate: "2026-07-20" },
        { locationId: "swallows", startDate: "2026-07-14", endDate: "2026-07-16" },
      ],
      yearlyClosures: [],
      forDateLA: "2026-07-15",
    });
    expect(result).toBeNull();
  });

  it("returns null when the only shared pool is hidden", () => {
    const result = resolveDefaultPool({
      pools: [
        pool({ id: "home", isHomePool: true }),
        pool({ id: "egret", priority: 1, isActive: false }),
      ],
      oneOffClosures: [],
      yearlyClosures: [],
      forDateLA: "2026-07-15",
    });
    expect(result).toBeNull();
  });

  it("breaks ties by createdAt when priorities match", () => {
    const result = resolveDefaultPool({
      pools: [
        pool({ id: "younger", priority: 1, createdAt: "2026-06-01T00:00:00.000Z" }),
        pool({ id: "older", priority: 1, createdAt: "2026-01-01T00:00:00.000Z" }),
      ],
      oneOffClosures: [],
      yearlyClosures: [],
      forDateLA: "2026-07-15",
    });
    expect(result).toBe("older");
  });

  it("falls through to the next priority when the top shared pool is yearly-closed", () => {
    // Mirrors the actual seed: Egret priority 1 with Nov 1 → Feb 28
    // yearly closure, Swallows priority 2 with none. Dec 17 is inside
    // Egret's winter window, so Swallows wins.
    const result = resolveDefaultPool({
      pools: [
        pool({ id: "egret", priority: 1 }),
        pool({ id: "swallows", priority: 2 }),
        pool({ id: "commons", priority: 3 }),
      ],
      oneOffClosures: [],
      yearlyClosures: [
        { locationId: "egret", startMonth: 11, startDay: 1, endMonth: 2, endDay: 28 },
      ],
      forDateLA: "2026-12-17",
    });
    expect(result).toBe("swallows");
  });

  it("falls through all shared pools when every one is closed", () => {
    const result = resolveDefaultPool({
      pools: [
        pool({ id: "egret", priority: 1 }),
        pool({ id: "swallows", priority: 2 }),
      ],
      oneOffClosures: [
        { locationId: "swallows", startDate: "2026-11-26", endDate: "2026-11-26" },
      ],
      yearlyClosures: [
        { locationId: "egret", startMonth: 11, startDay: 1, endMonth: 2, endDay: 28 },
      ],
      forDateLA: "2026-11-26",
    });
    expect(result).toBeNull();
  });

  // Axiom seed-realistic scenarios: Egret (p1) with Nov 1 → Feb 28 winter
  // closure, Swallows (p2), The Commons (p3).
  describe("seed scenarios (Egret / Swallows / The Commons with Egret winter rule)", () => {
    const axiomPools = [
      pool({ id: "egret", priority: 1 }),
      pool({ id: "swallows", priority: 2 }),
      pool({ id: "commons", priority: 3 }),
    ];
    const egretWinterRule = {
      locationId: "egret",
      startMonth: 11,
      startDay: 1,
      endMonth: 2,
      endDay: 28,
    };

    it("January date preselects Swallows (Egret's winter rule covers January)", () => {
      const result = resolveDefaultPool({
        pools: axiomPools,
        oneOffClosures: [],
        yearlyClosures: [egretWinterRule],
        forDateLA: "2027-01-15",
      });
      expect(result).toBe("swallows");
    });

    it("summer date preselects Egret (winter rule doesn't cover July)", () => {
      const result = resolveDefaultPool({
        pools: axiomPools,
        oneOffClosures: [],
        yearlyClosures: [egretWinterRule],
        forDateLA: "2027-07-15",
      });
      expect(result).toBe("egret");
    });

    it("reschedule-style fallback: Swallows wins when Egret is closed on the new date", () => {
      const result = resolveDefaultPool({
        pools: axiomPools,
        oneOffClosures: [],
        yearlyClosures: [egretWinterRule],
        forDateLA: "2027-02-01",
      });
      expect(result).toBe("swallows");
    });

    it("reschedule-style fallback: Commons wins when Egret + Swallows are both closed", () => {
      const result = resolveDefaultPool({
        pools: axiomPools,
        oneOffClosures: [
          { locationId: "swallows", startDate: "2027-02-01", endDate: "2027-02-07" },
        ],
        yearlyClosures: [egretWinterRule],
        forDateLA: "2027-02-01",
      });
      expect(result).toBe("commons");
    });

    it("closed pool never gets picked even when it's top priority", () => {
      // Egret is p1 but closed by a one-off on the viewed date.
      const result = resolveDefaultPool({
        pools: axiomPools,
        oneOffClosures: [
          { locationId: "egret", startDate: "2027-06-10", endDate: "2027-06-20" },
        ],
        yearlyClosures: [],
        forDateLA: "2027-06-15",
      });
      expect(result).toBe("swallows");
    });
  });

  // ADR 040 — home pools with isDefaultHomePool short-circuit the resolver
  // so Jason's family-page toggle is the preselect. Non-default home pools
  // pass through but never win.
  describe("default home pool (ADR 040)", () => {
    it("picks the family's default home pool over the top-priority shared pool", () => {
      const result = resolveDefaultPool({
        pools: [
          pool({ id: "altair", isHomePool: true, isDefaultHomePool: true, priority: 999 }),
          pool({ id: "egret", priority: 1 }),
          pool({ id: "swallows", priority: 2 }),
        ],
        oneOffClosures: [],
        yearlyClosures: [],
        forDateLA: "2026-07-15",
      });
      expect(result).toBe("altair");
    });

    it("default home pool wins even when the top shared pool is closed on that date", () => {
      const result = resolveDefaultPool({
        pools: [
          pool({ id: "altair", isHomePool: true, isDefaultHomePool: true }),
          pool({ id: "egret", priority: 1 }),
        ],
        oneOffClosures: [
          { locationId: "egret", startDate: "2026-07-10", endDate: "2026-07-20" },
        ],
        yearlyClosures: [],
        forDateLA: "2026-07-15",
      });
      expect(result).toBe("altair");
    });

    it("inactive default home pool falls through to the shared resolver", () => {
      const result = resolveDefaultPool({
        pools: [
          pool({ id: "altair", isHomePool: true, isDefaultHomePool: true, isActive: false }),
          pool({ id: "egret", priority: 1 }),
          pool({ id: "swallows", priority: 2 }),
        ],
        oneOffClosures: [],
        yearlyClosures: [],
        forDateLA: "2026-07-15",
      });
      expect(result).toBe("egret");
    });

    it("non-default home pool does not win — shared resolver still runs", () => {
      const result = resolveDefaultPool({
        pools: [
          pool({ id: "altair", isHomePool: true, isDefaultHomePool: false }),
          pool({ id: "egret", priority: 1 }),
        ],
        oneOffClosures: [],
        yearlyClosures: [],
        forDateLA: "2026-07-15",
      });
      expect(result).toBe("egret");
    });

    it("default home pool wins even when every shared pool is closed", () => {
      // The caller — booking + reschedule pickers — passes the family's
      // home pools and the shared pools. The resolver short-circuits to
      // the default home before looking at shared closures at all.
      const result = resolveDefaultPool({
        pools: [
          pool({ id: "altair", isHomePool: true, isDefaultHomePool: true }),
          pool({ id: "egret", priority: 1 }),
        ],
        oneOffClosures: [
          { locationId: "egret", startDate: "2026-07-10", endDate: "2026-07-20" },
        ],
        yearlyClosures: [],
        forDateLA: "2026-07-15",
      });
      expect(result).toBe("altair");
    });
  });
});
