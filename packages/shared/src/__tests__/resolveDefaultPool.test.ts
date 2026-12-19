import { describe, expect, it } from "vitest";

import { resolveDefaultPool, type ResolvablePool } from "../lib/resolveDefaultPool";

function pool(overrides: Partial<ResolvablePool> & { id: string }): ResolvablePool {
  return {
    id: overrides.id,
    isActive: overrides.isActive ?? true,
    isHomePool: overrides.isHomePool ?? false,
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
});
