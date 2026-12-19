import { closureCoversDate } from "../schemas/booking";

import type { YearlyClosureRule } from "./yearlyClosureCoversDate";
import { yearlyClosureCoversDate } from "./yearlyClosureCoversDate";

// Shape of a pool that can be a default. Only the fields the resolver
// needs are listed so this helper doesn't drag in the full Lesson
// schema. Callers typically pass in rows from GET /locations (parent)
// or GET /coach/locations (coach), both of which carry these fields.
export interface ResolvablePool {
  id: string;
  isActive: boolean;
  isHomePool: boolean;
  priority: number;
  createdAt?: string;
}

export interface ResolvableClosure {
  locationId: string;
  startDate: string;
  endDate: string;
}

export interface ResolvableYearlyClosure extends YearlyClosureRule {
  locationId: string;
}

export interface ResolveDefaultPoolInput {
  pools: readonly ResolvablePool[];
  oneOffClosures: readonly ResolvableClosure[];
  yearlyClosures: readonly ResolvableYearlyClosure[];
  // LA calendar date of the booking, YYYY-MM-DD.
  forDateLA: string;
}

// Picks the default pool for a given booking date. Rules:
//
//   1. Only shared pools (isHomePool === false) are candidates. Home
//      pools never become a default and never get picked by auto-move.
//   2. Hidden pools (isActive === false) are skipped.
//   3. Any pool with a one-off closure or yearly closure that covers
//      forDateLA is skipped.
//   4. The remaining candidates sort by (priority ASC, createdAt ASC);
//      the first id wins.
//   5. If no candidate survives, returns null — the caller decides
//      what to show (the old "always Swallows" fallback is gone).
export function resolveDefaultPool(input: ResolveDefaultPoolInput): string | null {
  const { pools, oneOffClosures, yearlyClosures, forDateLA } = input;

  const candidates = pools.filter((pool) => {
    if (pool.isHomePool) return false;
    if (!pool.isActive) return false;
    const oneOff = oneOffClosures.some(
      (closure) =>
        closure.locationId === pool.id && closureCoversDate(closure, forDateLA),
    );
    if (oneOff) return false;
    const yearly = yearlyClosures.some(
      (closure) =>
        closure.locationId === pool.id && yearlyClosureCoversDate(closure, forDateLA),
    );
    if (yearly) return false;
    return true;
  });

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    const aCreated = a.createdAt ?? "";
    const bCreated = b.createdAt ?? "";
    return aCreated.localeCompare(bCreated);
  });

  return candidates[0]?.id ?? null;
}
