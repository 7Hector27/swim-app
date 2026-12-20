// Shared loader for a household's pricing context. Single read that
// returns the raw coach flags plus the derived effective group size,
// so the checkout path, the reschedule check, and the balance endpoint
// can all stay in lockstep without re-deriving it.

import { and, eq, isNull, sql } from "drizzle-orm";
import {
  effectiveUsualGroupSize,
  type HouseholdGroupInput,
  type SwimmerCount,
} from "@swim-app/shared";

import { db } from "../db/client";
import { households, swimmers } from "../db/schema";

export interface HouseholdPricingContext extends HouseholdGroupInput {
  activeSwimmerCount: number;
  effectiveUsualGroupSize: SwimmerCount;
}

export class HouseholdNotFoundError extends Error {
  constructor(public readonly householdId: string) {
    super("household_not_found");
    this.name = "HouseholdNotFoundError";
  }
}

export async function loadHouseholdPricing(
  householdId: string,
  tx: typeof db = db,
): Promise<HouseholdPricingContext> {
  const rows = await tx
    .select({
      usualGroupSize: households.usualGroupSize,
      alwaysChargeOneKidRate: households.alwaysChargeOneKidRate,
      allowFourKidLessons: households.allowFourKidLessons,
      activeSwimmerCount: sql<string>`COUNT(${swimmers.id})`,
    })
    .from(households)
    .leftJoin(
      swimmers,
      and(eq(swimmers.householdId, households.id), isNull(swimmers.archivedAt)),
    )
    .where(eq(households.id, householdId))
    .groupBy(
      households.id,
      households.usualGroupSize,
      households.alwaysChargeOneKidRate,
      households.allowFourKidLessons,
    );

  const row = rows[0];
  if (!row) throw new HouseholdNotFoundError(householdId);

  const input: HouseholdGroupInput = {
    usualGroupSize: row.usualGroupSize,
    alwaysChargeOneKidRate: row.alwaysChargeOneKidRate,
    allowFourKidLessons: row.allowFourKidLessons,
  };
  const activeSwimmerCount = Number(row.activeSwimmerCount);
  return {
    ...input,
    activeSwimmerCount,
    effectiveUsualGroupSize: effectiveUsualGroupSize(input, activeSwimmerCount),
  };
}
