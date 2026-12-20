// Parent-facing CRUD for a family's own home pools (ADR 044).
//
// Parents can add, rename, and hide their own home pools. Add works like
// this:
//   1. Call Google Routes BEFORE opening the transaction to confirm the
//      address is routable and to collect drive times to every active
//      pool (shared + other home). If Google can't route to the address,
//      reject the create with 422 and never insert a row.
//   2. Pre-generate the pool id, open one transaction that inserts the
//      pool, the directional drive-time rows, the audit log entry, and
//      the coach's bell-row notification.
//   3. Compare min drive to any shared pool vs
//      availability_config.max_family_pool_drive_minutes. Within the
//      limit → approval_status='approved' + the notification carries
//      status='auto_approved'. Beyond it → 'pending' and
//      status='pending'.
//
// Parents cannot edit their pool's address (deferred to v2 — would
// invalidate drive-time rows + re-open the approval window). Hide uses
// the same 409 pattern as the coach route when upcoming lessons still
// reference the pool.

import { randomUUID } from "crypto";
import { Router } from "express";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import type {
  CreateParentHomePoolBody,
  HomePoolHideBlockedLesson,
  LessonLocation,
  ParentHomePoolCreateResponse,
  PatchParentHomePoolBody,
} from "@swim-app/shared";
import {
  CreateParentHomePoolBodySchema,
  PatchParentHomePoolBodySchema,
} from "@swim-app/shared";
import { db } from "../db/client";
import {
  availabilityConfig,
  coachNotifications,
  householdAuditLog,
  lessonLocations,
  lessons,
  lessonSwimmers,
  poolDriveTimes,
  profiles,
  swimmers,
} from "../db/schema";
import { requireUser } from "../middleware/requireUser";
import { requireParent } from "../middleware/requireParent";
import { requireHouseholdMember } from "../middleware/requireHouseholdMember";
import { requireHouseholdRole } from "../middleware/requireHouseholdRole";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import { getDriveTimeService } from "../services/driveTimes";
import type { MatrixCell } from "../services/driveTimes/types";

export const parentHomePoolsRouter = Router();

const PoolIdParamsSchema = z.object({ poolId: z.string().uuid() });

function toApi(row: typeof lessonLocations.$inferSelect): LessonLocation {
  return {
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
  };
}

// GET /households/me/home-pools — list of this family's own home pools.
parentHomePoolsRouter.get(
  "/households/me/home-pools",
  requireUser,
  requireParent,
  requireHouseholdMember,
  validate({}),
  asyncHandler(async (req, res) => {
    const householdId = req.householdId!;
    const rows = await db
      .select()
      .from(lessonLocations)
      .where(eq(lessonLocations.householdId, householdId))
      .orderBy(desc(lessonLocations.isActive));
    res.json(rows.map(toApi));
  }),
);

// POST /households/me/home-pools — add a home pool for this family. Owner
// or manager only — viewers can see pools but can't add them.
parentHomePoolsRouter.post(
  "/households/me/home-pools",
  requireUser,
  requireParent,
  requireHouseholdMember,
  requireHouseholdRole("manager"),
  validate({ body: CreateParentHomePoolBodySchema }),
  asyncHandler(async (req, res) => {
    const householdId = req.householdId!;
    const body = req.body as CreateParentHomePoolBody;

    // Step 1: Load the drive-time budget (coach setting) and every
    // currently active pool so we can call Google OUTSIDE the tx.
    const [configRow, activePools] = await Promise.all([
      db.select().from(availabilityConfig).limit(1),
      db
        .select({
          id: lessonLocations.id,
          address: lessonLocations.address,
          city: lessonLocations.city,
          state: lessonLocations.state,
          zip: lessonLocations.zip,
          householdId: lessonLocations.householdId,
        })
        .from(lessonLocations)
        .where(eq(lessonLocations.isActive, true)),
    ]);
    const config = configRow[0];
    if (!config) {
      res.status(503).json({ error: "Availability config not found" });
      return;
    }

    // Step 2: Call Google Routes with the new pool as a brand-new
    // waypoint. Pre-generate its UUID so the matrix result keys line up
    // with the row we'll insert in step 3.
    const newPoolId = randomUUID();
    const newPoolWaypoint = {
      id: newPoolId,
      address: `${body.address}, ${body.city}, ${body.state} ${body.zip}`,
    };
    const otherWaypoints = activePools.map((pool) => ({
      id: pool.id,
      address: `${pool.address}, ${pool.city}, ${pool.state} ${pool.zip}`,
    }));
    const sharedPoolIds = new Set(
      activePools.filter((pool) => pool.householdId === null).map((pool) => pool.id),
    );

    const service = getDriveTimeService();
    const outbound = otherWaypoints.length === 0
      ? { ok: true as const, cells: [] as MatrixCell[] }
      : await service.computeMatrix([newPoolWaypoint], otherWaypoints);
    const inbound = otherWaypoints.length === 0
      ? { ok: true as const, cells: [] as MatrixCell[] }
      : await service.computeMatrix(otherWaypoints, [newPoolWaypoint]);

    if (!outbound.ok || !inbound.ok) {
      res.status(502).json({
        error: "drive_times_unavailable",
        detail: "We couldn't reach the routing service. Try again in a minute.",
      });
      return;
    }
    const allCells = [...outbound.cells, ...inbound.cells];

    // Address-validity check: Google returns routable=false (and status
    // != OK) when it can't find a usable route to the waypoint. Reject
    // the create with a clear message — we never insert an unroutable
    // pool.
    const anyOutboundRoutable = outbound.cells.some((cell) => cell.routable);
    if (otherWaypoints.length > 0 && !anyOutboundRoutable) {
      res.status(422).json({
        error: "address_not_routable",
        detail: "Google couldn't find a driving route to this address. Check the street, city, state, and zip.",
      });
      return;
    }

    // Step 3: compute min drive to shared, decide approval_status, open
    // ONE transaction for pool + drive-time rows + audit + coach bell.
    const sharedDriveMinutes = outbound.cells
      .filter((cell) => cell.routable && sharedPoolIds.has(cell.toId))
      .map((cell) => cell.durationMinutes);
    const minDrive = sharedDriveMinutes.length > 0 ? Math.min(...sharedDriveMinutes) : null;

    // Within the budget → auto-approved; beyond or missing → pending.
    const withinLimit =
      minDrive !== null && minDrive <= config.maxFamilyPoolDriveMinutes;
    const approvalStatus: "approved" | "pending" = withinLimit ? "approved" : "pending";
    const notificationStatus: "auto_approved" | "pending" = withinLimit
      ? "auto_approved"
      : "pending";

    const { inserted, coachId } = await db.transaction(async (tx) => {
      if (body.isDefault) {
        // The partial unique index requires at most one active default
        // per household. Flip the prior default off in the same tx so the
        // insert doesn't violate the constraint.
        await tx
          .update(lessonLocations)
          .set({ isDefaultHomePool: false })
          .where(
            and(
              eq(lessonLocations.householdId, householdId),
              eq(lessonLocations.isDefaultHomePool, true),
              eq(lessonLocations.isActive, true),
            ),
          );
      }

      const rows = await tx
        .insert(lessonLocations)
        .values({
          id: newPoolId,
          name: body.name,
          address: body.address,
          city: body.city,
          state: body.state,
          zip: body.zip,
          householdId,
          isActive: true,
          priority: 999,
          isDefaultHomePool: body.isDefault,
          approvalStatus,
        })
        .returning();
      const row = rows[0]!;

      // Drive-time rows — google-sourced, raw minutes (no buffer here;
      // the slot engine adds drive_time_buffer_minutes at read time).
      const routableCells = allCells.filter((cell) => cell.routable);
      if (routableCells.length > 0) {
        await tx.insert(poolDriveTimes).values(
          routableCells.map((cell) => ({
            fromLocationId: cell.fromId,
            toLocationId: cell.toId,
            minutes: cell.durationMinutes,
            source: "google" as const,
          })),
        );
      }

      await tx.insert(householdAuditLog).values({
        householdId,
        actorId: req.profile.id,
        action: "parent_home_pool_requested",
        payload: {
          poolId: newPoolId,
          approvalStatus,
          driveMinutesToNearestSharedPool: minDrive,
        },
      });

      // Coach bell — one row with category='parent_pool_added', no
      // lesson_id / batch_id. Loaded through the ADR 031 drain.
      const coachRow = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(eq(profiles.role, "coach"))
        .limit(1);
      const coach = coachRow[0];
      if (coach) {
        await tx.insert(coachNotifications).values({
          profileId: coach.id,
          category: "parent_pool_added",
          urgency: "standard",
          payload: {
            householdId,
            poolId: newPoolId,
            poolName: body.name,
            status: notificationStatus,
            driveMinutes: minDrive,
          },
          clickUrl: `/coach/families/${householdId}`,
          tag: `parent-pool-added:${newPoolId}`,
        });
      }

      return { inserted: row, coachId: coach?.id ?? null };
    });

    const responseBody: ParentHomePoolCreateResponse = {
      pool: toApi(inserted),
      driveMinutesToNearestSharedPool: minDrive,
    };
    // coachId is captured only for future diagnostics — the notification
    // itself is already enqueued.
    void coachId;
    res.status(201).json(responseBody);
  }),
);

// PATCH /households/me/home-pools/:poolId — rename + default-flag only.
parentHomePoolsRouter.patch(
  "/households/me/home-pools/:poolId",
  requireUser,
  requireParent,
  requireHouseholdMember,
  requireHouseholdRole("manager"),
  validate({ params: PoolIdParamsSchema, body: PatchParentHomePoolBodySchema }),
  asyncHandler(async (req, res) => {
    const householdId = req.householdId!;
    const { poolId } = req.params as { poolId: string };
    const body = req.body as PatchParentHomePoolBody;

    const updated = await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(lessonLocations)
        .where(
          and(
            eq(lessonLocations.id, poolId),
            eq(lessonLocations.householdId, householdId),
          ),
        )
        .limit(1);
      if (!existing[0]) return null;

      if (body.isDefault === true) {
        await tx
          .update(lessonLocations)
          .set({ isDefaultHomePool: false })
          .where(
            and(
              eq(lessonLocations.householdId, householdId),
              eq(lessonLocations.isDefaultHomePool, true),
              eq(lessonLocations.isActive, true),
            ),
          );
      }

      const rows = await tx
        .update(lessonLocations)
        .set({
          ...(body.name !== undefined && { name: body.name }),
          ...(body.isDefault !== undefined && { isDefaultHomePool: body.isDefault }),
        })
        .where(
          and(
            eq(lessonLocations.id, poolId),
            eq(lessonLocations.householdId, householdId),
          ),
        )
        .returning();

      await tx.insert(householdAuditLog).values({
        householdId,
        actorId: req.profile.id,
        action: "parent_home_pool_updated",
        payload: { poolId, patch: body },
      });

      return rows[0] ?? null;
    });

    if (!updated) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json(toApi(updated));
  }),
);

// DELETE /households/me/home-pools/:poolId — soft-delete (is_active=false).
// 409 with blocking-lessons payload when upcoming lessons still reference
// the pool (same shape as the coach-hide 409 — ADR 040 pattern).
parentHomePoolsRouter.delete(
  "/households/me/home-pools/:poolId",
  requireUser,
  requireParent,
  requireHouseholdMember,
  requireHouseholdRole("manager"),
  validate({ params: PoolIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const householdId = req.householdId!;
    const { poolId } = req.params as { poolId: string };

    const now = new Date();
    const blockingLessons = await db
      .select({
        id: lessons.id,
        startsAt: lessons.startsAt,
        swimmerFirstName: swimmers.firstName,
      })
      .from(lessons)
      .innerJoin(lessonSwimmers, eq(lessonSwimmers.lessonId, lessons.id))
      .innerJoin(swimmers, eq(swimmers.id, lessonSwimmers.swimmerId))
      .where(
        and(
          eq(lessons.locationId, poolId),
          gte(lessons.startsAt, now),
          inArray(lessons.status, ["pending", "approved"]),
        ),
      );

    if (blockingLessons.length > 0) {
      const grouped = new Map<string, HomePoolHideBlockedLesson>();
      for (const row of blockingLessons) {
        const current = grouped.get(row.id);
        if (current) {
          current.swimmerFirstNames.push(row.swimmerFirstName);
          continue;
        }
        grouped.set(row.id, {
          lessonId: row.id,
          startsAt: row.startsAt.toISOString(),
          swimmerFirstNames: [row.swimmerFirstName],
        });
      }
      res.status(409).json({
        error: "home_pool_hide_blocked",
        lessons: Array.from(grouped.values()),
      });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const rows = await tx
        .update(lessonLocations)
        .set({ isActive: false, isDefaultHomePool: false })
        .where(
          and(
            eq(lessonLocations.id, poolId),
            eq(lessonLocations.householdId, householdId),
          ),
        )
        .returning();
      if (!rows[0]) return null;
      await tx.insert(householdAuditLog).values({
        householdId,
        actorId: req.profile.id,
        action: "parent_home_pool_hidden",
        payload: { poolId },
      });
      return rows[0];
    });

    if (!result) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.status(204).end();
  }),
);
