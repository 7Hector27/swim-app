import { Router } from "express";
import { and, asc, eq, isNull, or } from "drizzle-orm";
import type { LessonLocation } from "@swim-app/shared";
import { db } from "../db/client";
import { lessonLocations } from "../db/schema";
import { requireUser } from "../middleware/requireUser";
import { requireParent } from "../middleware/requireParent";
import { requireHouseholdMember } from "../middleware/requireHouseholdMember";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";

export const locationsRouter = Router();

locationsRouter.use(requireUser, requireParent, requireHouseholdMember);

// GET /locations — shared pools + caller's home pools (ADR 040).
//
// Shared pools (household_id IS NULL) sort by `priority ASC`; ties resolve
// by created_at. Home pools (the caller's household only) land after
// shared pools in the sort. The booking UI runs the shared
// `resolveDefaultPool` helper against the date the parent picks — that
// helper picks the caller's default home pool (isDefaultHomePool) first,
// then falls back to the top-priority shared pool. Home pools belonging
// to other households are never returned.
locationsRouter.get(
  "/",
  validate({}),
  asyncHandler(async (req, res) => {
    const rows = await db
      .select()
      .from(lessonLocations)
      .where(
        and(
          eq(lessonLocations.isActive, true),
          or(
            isNull(lessonLocations.householdId),
            eq(lessonLocations.householdId, req.householdId),
          ),
        ),
      )
      .orderBy(asc(lessonLocations.priority), asc(lessonLocations.createdAt));

    const body: LessonLocation[] = rows.map((row) => ({
      id: row.id,
      name: row.name,
      address: row.address,
      city: row.city,
      state: row.state,
      zip: row.zip,
      isHomePool: row.householdId !== null,
      isActive: row.isActive,
      priority: row.priority,
      isDefaultHomePool: row.isDefaultHomePool,
      approvalStatus: row.approvalStatus,
      approvalReason: row.approvalReason,
      driveTimeFailedAt: row.driveTimeFailedAt?.toISOString() ?? null,
    }));

    res.json(body);
  }),
);
