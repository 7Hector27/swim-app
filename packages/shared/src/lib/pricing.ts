import type { LessonDurationMinutes } from "../schemas/booking";
import type { PackageTier, SwimmerCount } from "../schemas/payments";

export const LESSON_DURATION_MINUTES_ORDERED: readonly LessonDurationMinutes[] = [
  60, 45, 30,
];

// All public amounts in integer cents. The rate card is the single source of
// truth for lesson and package pricing; API callers compute amounts via these
// functions and never trust an amount passed in by the browser.
//
// Rate card (ADR 043), per hour of one household (one coach, one slot,
// multiple kids):
//   1 swimmer  → $120   (12000 cents)
//   2 swimmers → $160   (16000 cents)
//   3 swimmers → $216   (21600 cents)
//   4 swimmers → $288   (28800 cents)
//
// Every quarter-hour lands on a whole dollar; priceForLesson never returns a
// half-dollar value. Packages inherit their numbers from this map via the
// 10% / 20% discounts in PACKAGE_SPEC.

export const SWIMMER_COUNTS: readonly SwimmerCount[] = [1, 2, 3, 4];
export const PACKAGE_TIERS: readonly PackageTier[] = ["cannonball", "deep_end"];

const HOURLY_RATE_CENTS: Record<SwimmerCount, number> = {
  1: 12_000,
  2: 16_000,
  3: 21_600,
  4: 28_800,
};

// Parent-only: which lesson lengths a parent can self-book for each
// swimmer count. Coach booking ignores this map; Jason can book any
// combination. 4-kid is additionally gated at the household level on
// allow_four_kid_lessons — this map alone doesn't say "this family can
// book 4-kid", only "4-kid, if allowed, must be 60 min".
export const LENGTHS_ALLOWED_BY_GROUP: Record<
  SwimmerCount,
  readonly LessonDurationMinutes[]
> = {
  1: [30, 45, 60],
  2: [45, 60],
  3: [60],
  4: [60],
};

export function isParentBookableLength(
  durationMinutes: LessonDurationMinutes,
  swimmerCount: SwimmerCount,
): boolean {
  return LENGTHS_ALLOWED_BY_GROUP[swimmerCount].includes(durationMinutes);
}

// Shortest parent-bookable length for a given group size. Used by the
// book calendar + reschedule UIs: when the parent changes swimmer count
// and the current length isn't valid for the new group, auto-switch to
// the shortest shape so the slot grid stays in sync with what the
// server will actually accept. 1 → 30, 2 → 45, 3 or 4 → 60.
export function shortestAllowedLength(
  swimmerCount: SwimmerCount,
): LessonDurationMinutes {
  const list = LENGTHS_ALLOWED_BY_GROUP[swimmerCount];
  return list[0] ?? 60;
}

// Package definition: hours of credit and the percentage discount applied to
// the matching hourly rate. Price = credit × (1 − discountPct/100), always an
// integer-cent value for the four supported discount × swimmer-count combos.
const PACKAGE_SPEC: Record<PackageTier, { hours: number; discountPct: number }> = {
  cannonball: { hours: 10, discountPct: 10 },
  deep_end: { hours: 20, discountPct: 20 },
};

export function hourlyRateCents(swimmerCount: SwimmerCount): number {
  return HOURLY_RATE_CENTS[swimmerCount];
}

export function priceForLesson(
  durationMinutes: LessonDurationMinutes,
  swimmerCount: SwimmerCount,
): number {
  return (hourlyRateCents(swimmerCount) * durationMinutes) / 60;
}

export interface PackagePriceResult {
  creditCents: number;
  priceCents: number;
  bonusCents: number;
}

export function packagePrice(
  tier: PackageTier,
  swimmerCount: SwimmerCount,
): PackagePriceResult {
  const spec = PACKAGE_SPEC[tier];
  const creditCents = hourlyRateCents(swimmerCount) * spec.hours;
  const priceCents = (creditCents * (100 - spec.discountPct)) / 100;
  const bonusCents = creditCents - priceCents;
  return { creditCents, priceCents, bonusCents };
}

// Floor the balance to the nearest half-hour of a lesson at the given hourly
// rate (cents). Defaults to the 1-swimmer private rate ($120/hr) so existing
// callers keep their behavior; the balance endpoint passes the household's
// effective-group rate in so the "≈ N hours" line reflects what parents
// actually buy.
export function approximatePrivateHours(
  balanceCents: number,
  hourlyRateCentsOverride: number = HOURLY_RATE_CENTS[1],
): number {
  if (balanceCents <= 0) return 0;
  const halfHourCents = hourlyRateCentsOverride / 2;
  if (halfHourCents <= 0) return 0;
  return Math.floor(balanceCents / halfHourCents) / 2;
}

// Inputs for deriving a household's effective usual group size for pricing.
export interface HouseholdGroupInput {
  // Coach-set override. When null, the default is computed from active
  // swimmers with the 3/4 cap.
  usualGroupSize: number | null;
  alwaysChargeOneKidRate: boolean;
  allowFourKidLessons: boolean;
}

// Effective usual group size for pricing. Collapses to 1 whenever the
// household is on the "always charge the 1-kid rate" flag. Otherwise
// honors the coach override, and otherwise falls back to the active
// swimmer count capped at 3 (or 4 when the four-kid flag is on).
export function effectiveUsualGroupSize(
  household: HouseholdGroupInput,
  activeSwimmerCount: number,
): SwimmerCount {
  if (household.alwaysChargeOneKidRate) return 1;
  if (household.usualGroupSize !== null) {
    return clampSwimmerCount(household.usualGroupSize);
  }
  const cap = household.allowFourKidLessons ? 4 : 3;
  const base = activeSwimmerCount >= 1 ? activeSwimmerCount : 1;
  return clampSwimmerCount(Math.min(base, cap));
}

export function clampSwimmerCount(value: number): SwimmerCount {
  if (value <= 1) return 1;
  if (value >= 4) return 4;
  return value as SwimmerCount;
}

// For the balance card "See what this covers" grid: given a balance in
// cents and a group size + duration, how many whole lessons could be
// bought at that cell's price? Floor to a whole lesson so the UI doesn't
// promise a half-slot.
export function lessonsCoveredBy(
  balanceCents: number,
  durationMinutes: LessonDurationMinutes,
  swimmerCount: SwimmerCount,
): number {
  if (balanceCents <= 0) return 0;
  const perLesson = priceForLesson(durationMinutes, swimmerCount);
  if (perLesson <= 0) return 0;
  return Math.floor(balanceCents / perLesson);
}
