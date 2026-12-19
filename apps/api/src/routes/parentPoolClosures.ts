// Parent-facing pool-closures endpoints. Mirror the coach /coach/pool-closures
// and /coach/pool-closures-yearly list routes, scoped to shared pools only
// and with internal notes stripped so coach-authored follow-up text (e.g.
// "waiting on maintenance to re-chlorinate") never leaks to parents.
//
// Used by the booking + reschedule pickers to run resolveDefaultPool with
// closure data, mark the DEFAULT badge per selected date, and disable
// pools that are closed on that date.

import { Router } from "express";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { PoolClosure, PoolClosureYearly } from "@swim-app/shared";

import { db } from "../db/client";
import { lessonLocations, poolClosures, poolClosuresYearly } from "../db/schema";
import { asyncHandler } from "../middleware/asyncHandler";
import { requireHouseholdMember } from "../middleware/requireHouseholdMember";
import { requireParent } from "../middleware/requireParent";
import { requireUser } from "../middleware/requireUser";
import { validate } from "../middleware/validate";

export const parentPoolClosuresRouter = Router();

parentPoolClosuresRouter.use(requireUser, requireParent, requireHouseholdMember);

parentPoolClosuresRouter.get(
  "/pool-closures",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({
        id: poolClosures.id,
        locationId: poolClosures.locationId,
        startDate: poolClosures.startDate,
        endDate: poolClosures.endDate,
        createdAt: poolClosures.createdAt,
      })
      .from(poolClosures)
      .innerJoin(lessonLocations, eq(lessonLocations.id, poolClosures.locationId))
      .where(and(isNull(lessonLocations.householdId), eq(lessonLocations.isActive, true)))
      .orderBy(asc(poolClosures.startDate));

    const body: PoolClosure[] = rows.map((row) => ({
      id: row.id,
      locationId: row.locationId,
      startDate: row.startDate,
      endDate: row.endDate,
      note: null,
      createdAt: row.createdAt.toISOString(),
    }));
    res.json(body);
  }),
);

parentPoolClosuresRouter.get(
  "/pool-closures-yearly",
  validate({}),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .select({
        id: poolClosuresYearly.id,
        locationId: poolClosuresYearly.locationId,
        startMonth: poolClosuresYearly.startMonth,
        startDay: poolClosuresYearly.startDay,
        endMonth: poolClosuresYearly.endMonth,
        endDay: poolClosuresYearly.endDay,
        createdAt: poolClosuresYearly.createdAt,
      })
      .from(poolClosuresYearly)
      .innerJoin(lessonLocations, eq(lessonLocations.id, poolClosuresYearly.locationId))
      .where(and(isNull(lessonLocations.householdId), eq(lessonLocations.isActive, true)))
      .orderBy(
        asc(poolClosuresYearly.startMonth),
        asc(poolClosuresYearly.startDay),
      );

    const body: PoolClosureYearly[] = rows.map((row) => ({
      id: row.id,
      locationId: row.locationId,
      startMonth: row.startMonth,
      startDay: row.startDay,
      endMonth: row.endMonth,
      endDay: row.endDay,
      note: null,
      createdAt: row.createdAt.toISOString(),
    }));
    res.json(body);
  }),
);
