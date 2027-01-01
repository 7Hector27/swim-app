import { describe, expect, it } from "vitest";

import {
  LENGTHS_ALLOWED_BY_GROUP,
  MIN_CARD_PAYMENT_CENTS,
  approximatePrivateHours,
  billableSwimmerCount,
  bookingShortfallCents,
  effectiveUsualGroupSize,
  hourlyRateCents,
  isParentBookableLength,
  lessonsCoveredBy,
  packagePrice,
  priceForLesson,
  shortestAllowedLength,
} from "../lib/pricing";

describe("hourlyRateCents (ADR 043 rate card)", () => {
  it("returns $120 / $160 / $216 / $288 for 1–4 swimmers", () => {
    expect(hourlyRateCents(1)).toBe(12_000);
    expect(hourlyRateCents(2)).toBe(16_000);
    expect(hourlyRateCents(3)).toBe(21_600);
    expect(hourlyRateCents(4)).toBe(28_800);
  });
});

describe("priceForLesson", () => {
  // Every duration × swimmer-count cell. Under the new rate card every
  // quarter-hour lands on a whole dollar — there is no half-dollar case.
  const cases: Array<{ duration: 30 | 45 | 60; swimmers: 1 | 2 | 3 | 4; cents: number }> = [
    { duration: 30, swimmers: 1, cents: 6_000 },
    { duration: 30, swimmers: 2, cents: 8_000 },
    { duration: 30, swimmers: 3, cents: 10_800 },
    { duration: 30, swimmers: 4, cents: 14_400 },
    { duration: 45, swimmers: 1, cents: 9_000 },
    { duration: 45, swimmers: 2, cents: 12_000 },
    { duration: 45, swimmers: 3, cents: 16_200 },
    { duration: 45, swimmers: 4, cents: 21_600 },
    { duration: 60, swimmers: 1, cents: 12_000 },
    { duration: 60, swimmers: 2, cents: 16_000 },
    { duration: 60, swimmers: 3, cents: 21_600 },
    { duration: 60, swimmers: 4, cents: 28_800 },
  ];

  for (const { duration, swimmers, cents } of cases) {
    it(`prices a ${duration}-minute, ${swimmers}-swimmer lesson at ${cents} cents`, () => {
      expect(priceForLesson(duration, swimmers)).toBe(cents);
    });
  }

  it("every combination is a whole-dollar amount", () => {
    for (const { cents } of cases) {
      expect(cents % 100).toBe(0);
    }
  });
});

describe("packagePrice", () => {
  // 2 tiers × 4 swimmer counts. 10% off Cannonball, 20% off Deep End. All
  // combinations land on integer-cent values under the new rate card.
  const cases: Array<{
    tier: "cannonball" | "deep_end";
    swimmers: 1 | 2 | 3 | 4;
    creditCents: number;
    priceCents: number;
    bonusCents: number;
  }> = [
    { tier: "cannonball", swimmers: 1, creditCents: 120_000, priceCents: 108_000, bonusCents: 12_000 },
    { tier: "cannonball", swimmers: 2, creditCents: 160_000, priceCents: 144_000, bonusCents: 16_000 },
    { tier: "cannonball", swimmers: 3, creditCents: 216_000, priceCents: 194_400, bonusCents: 21_600 },
    { tier: "cannonball", swimmers: 4, creditCents: 288_000, priceCents: 259_200, bonusCents: 28_800 },
    { tier: "deep_end", swimmers: 1, creditCents: 240_000, priceCents: 192_000, bonusCents: 48_000 },
    { tier: "deep_end", swimmers: 2, creditCents: 320_000, priceCents: 256_000, bonusCents: 64_000 },
    { tier: "deep_end", swimmers: 3, creditCents: 432_000, priceCents: 345_600, bonusCents: 86_400 },
    { tier: "deep_end", swimmers: 4, creditCents: 576_000, priceCents: 460_800, bonusCents: 115_200 },
  ];

  for (const { tier, swimmers, creditCents, priceCents, bonusCents } of cases) {
    it(`${tier} for ${swimmers} swimmer(s) sells ${creditCents} credit for ${priceCents}`, () => {
      expect(packagePrice(tier, swimmers)).toEqual({ creditCents, priceCents, bonusCents });
    });
  }

  it("credit always equals price + bonus", () => {
    for (const { tier, swimmers } of cases) {
      const result = packagePrice(tier, swimmers);
      expect(result.creditCents).toBe(result.priceCents + result.bonusCents);
    }
  });

  it("cannonball discounts 10% and deep_end discounts 20%", () => {
    for (const swimmers of [1, 2, 3, 4] as const) {
      const canon = packagePrice("cannonball", swimmers);
      expect(canon.bonusCents * 10).toBe(canon.creditCents);
      const deep = packagePrice("deep_end", swimmers);
      expect(deep.bonusCents * 5).toBe(deep.creditCents);
    }
  });

  it("every combination is a whole-dollar price and bonus", () => {
    for (const { priceCents, bonusCents } of cases) {
      expect(priceCents % 100).toBe(0);
      expect(bonusCents % 100).toBe(0);
    }
  });
});

describe("LENGTHS_ALLOWED_BY_GROUP + isParentBookableLength", () => {
  it("exposes the fixed table 1→30/45/60, 2→45/60, 3→60, 4→60", () => {
    expect(LENGTHS_ALLOWED_BY_GROUP[1]).toEqual([30, 45, 60]);
    expect(LENGTHS_ALLOWED_BY_GROUP[2]).toEqual([45, 60]);
    expect(LENGTHS_ALLOWED_BY_GROUP[3]).toEqual([60]);
    expect(LENGTHS_ALLOWED_BY_GROUP[4]).toEqual([60]);
  });

  const cases: Array<{
    duration: 30 | 45 | 60;
    swimmers: 1 | 2 | 3 | 4;
    expected: boolean;
  }> = [
    { duration: 30, swimmers: 1, expected: true },
    { duration: 30, swimmers: 2, expected: false },
    { duration: 30, swimmers: 3, expected: false },
    { duration: 30, swimmers: 4, expected: false },
    { duration: 45, swimmers: 1, expected: true },
    { duration: 45, swimmers: 2, expected: true },
    { duration: 45, swimmers: 3, expected: false },
    { duration: 45, swimmers: 4, expected: false },
    { duration: 60, swimmers: 1, expected: true },
    { duration: 60, swimmers: 2, expected: true },
    { duration: 60, swimmers: 3, expected: true },
    { duration: 60, swimmers: 4, expected: true },
  ];

  for (const { duration, swimmers, expected } of cases) {
    it(`${duration}-min × ${swimmers}-swimmer → ${expected ? "parent-bookable" : "parent-blocked"}`, () => {
      expect(isParentBookableLength(duration, swimmers)).toBe(expected);
    });
  }
});

describe("shortestAllowedLength (ADR 043 auto-switch)", () => {
  // UI uses this to snap the parent's current duration back to the
  // shortest valid shape whenever the swimmer count changes to a group
  // that doesn't allow the previous choice (e.g. 30-min selected, then
  // 2 kids picked — switch to 45).
  it("returns 30 for 1 kid", () => {
    expect(shortestAllowedLength(1)).toBe(30);
  });
  it("returns 45 for 2 kids", () => {
    expect(shortestAllowedLength(2)).toBe(45);
  });
  it("returns 60 for 3 kids", () => {
    expect(shortestAllowedLength(3)).toBe(60);
  });
  it("returns 60 for 4 kids", () => {
    expect(shortestAllowedLength(4)).toBe(60);
  });
});

describe("effectiveUsualGroupSize", () => {
  const baseline = {
    usualGroupSize: null,
    alwaysChargeOneKidRate: false,
    allowFourKidLessons: false,
  };

  it("honors the coach override when set", () => {
    expect(
      effectiveUsualGroupSize({ ...baseline, usualGroupSize: 2 }, 4),
    ).toBe(2);
    expect(
      effectiveUsualGroupSize({ ...baseline, usualGroupSize: 1 }, 3),
    ).toBe(1);
  });

  it("collapses to 1 under always_charge_one_kid_rate regardless of other inputs", () => {
    expect(
      effectiveUsualGroupSize(
        { usualGroupSize: 3, alwaysChargeOneKidRate: true, allowFourKidLessons: true },
        4,
      ),
    ).toBe(1);
  });

  it("defaults to active swimmers capped at 3 when the 4-kid flag is off", () => {
    expect(effectiveUsualGroupSize(baseline, 1)).toBe(1);
    expect(effectiveUsualGroupSize(baseline, 2)).toBe(2);
    expect(effectiveUsualGroupSize(baseline, 3)).toBe(3);
    // A 4-swimmer family without allow_four_kid_lessons tops out at 3.
    expect(effectiveUsualGroupSize(baseline, 4)).toBe(3);
  });

  it("caps at 4 only when the 4-kid flag is on", () => {
    const fourKidOk = { ...baseline, allowFourKidLessons: true };
    expect(effectiveUsualGroupSize(fourKidOk, 4)).toBe(4);
    expect(effectiveUsualGroupSize(fourKidOk, 5)).toBe(4);
  });

  it("falls back to 1 when active swimmer count is 0 (edge case: no active swimmers)", () => {
    expect(effectiveUsualGroupSize(baseline, 0)).toBe(1);
  });

  it("clamps a coach override above the allowed range into 1..4", () => {
    expect(
      effectiveUsualGroupSize({ ...baseline, usualGroupSize: 7 }, 2),
    ).toBe(4);
    expect(
      effectiveUsualGroupSize({ ...baseline, usualGroupSize: 0 }, 2),
    ).toBe(1);
  });
});

describe("lessonsCoveredBy (new rate card)", () => {
  it("returns 0 for a non-positive balance", () => {
    expect(lessonsCoveredBy(0, 30, 1)).toBe(0);
    expect(lessonsCoveredBy(-1, 60, 2)).toBe(0);
  });

  it("floors to whole lessons at each cell's price", () => {
    // $60 for a 30-min private; $180 balance → 3 lessons, no change.
    expect(lessonsCoveredBy(18_000, 30, 1)).toBe(3);
    // One cent short of a 30-min private → 2 lessons.
    expect(lessonsCoveredBy(17_999, 30, 1)).toBe(2);
    // $288 for a 60-min 4-kid; $600 balance → 2 full lessons ($576).
    expect(lessonsCoveredBy(60_000, 60, 4)).toBe(2);
    // $120 for a 45-min 2-kid; $500 balance → 4 lessons ($480), with
    // $20 left over.
    expect(lessonsCoveredBy(50_000, 45, 2)).toBe(4);
  });
});

describe("approximatePrivateHours", () => {
  it("returns 0 for a zero or negative balance", () => {
    expect(approximatePrivateHours(0)).toBe(0);
    expect(approximatePrivateHours(-100)).toBe(0);
  });

  it("floors to the nearest half-hour of a single-swimmer private lesson by default", () => {
    // $120 / hr = 12000 cents; $60 / half-hour = 6000 cents.
    expect(approximatePrivateHours(5_999)).toBe(0);
    expect(approximatePrivateHours(6_000)).toBe(0.5);
    expect(approximatePrivateHours(11_999)).toBe(0.5);
    expect(approximatePrivateHours(12_000)).toBe(1);
    expect(approximatePrivateHours(18_000)).toBe(1.5);
    expect(approximatePrivateHours(120_000)).toBe(10);
    // Deep End buyer at $2,400 credit → 20 hours even.
    expect(approximatePrivateHours(240_000)).toBe(20);
  });

  it("covers 5.5 one-on-one hours for $684, whatever the family size", () => {
    expect(approximatePrivateHours(68_400)).toBe(5.5);
  });
});

describe("bookingShortfallCents", () => {
  const groups = [
    { durationMinutes: 60 as const, swimmerCount: 1 as const, quantity: 4 },
    { durationMinutes: 45 as const, swimmerCount: 2 as const, quantity: 1 },
  ];

  it("is exactly what several lessons are missing", () => {
    expect(bookingShortfallCents(groups, 30_000)).toBe(30_000);
    expect(bookingShortfallCents(groups, -1_000)).toBe(61_000);
  });

  it("is zero when the balance covers them, and never under Stripe's minimum", () => {
    expect(bookingShortfallCents(groups, 60_000)).toBe(0);
    expect(bookingShortfallCents(groups, 59_990)).toBe(MIN_CARD_PAYMENT_CENTS);
  });
});

describe("billableSwimmerCount", () => {
  it("collapses to one swimmer on the one-kid rate", () => {
    expect(billableSwimmerCount(3, true)).toBe(1);
    expect(billableSwimmerCount(3, false)).toBe(3);
  });
});
