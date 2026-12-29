// Parent-facing CRUD for a family's own home pools (ADR 044).
//
// Parents can add, rename, edit the address of, and hide their own home
// pools. Add works like this:
//   1. Call Google Routes BEFORE opening the transaction to confirm the
//      address is routable and to collect drive times to every active
//      pool (shared + other home). If Google can't route to the address,
//      reject the create with 422 and never insert a row.
//   2. Pre-generate the pool id, open one transaction that inserts the
//      pool, the directional drive-time rows, the audit log entry, and
//      the coach's bell-row notification.
//   3. Every new pool lands as 'pending' until the coach approves it,
//      however close it is and however many pools the family has. Google
//      unreachable → also sets the drive-time failure flag (never a 502
//      to the parent).
//
// Address edits run the same Google flow. An approved pool stays approved
// when the new address is within
// availability_config.max_family_pool_drive_minutes of a shared pool; every
// other edit lands as 'pending'. Address edits are rejected with 409
// home_pool_address_change_blocked when the pool still has upcoming lessons
// (parent reschedules or cancels first).
// Renames are always allowed. Delete soft-deletes with the same 409
// pattern when upcoming lessons exist.

import { randomUUID } from "crypto";
import { Router } from "express";
import { and, asc, desc, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type {
  CreateParentHomePoolBody,
  HomePoolHideBlockedLesson,
  LessonLocation,
  ParentHomePoolCreateResponse,
  PatchParentHomePoolBody,
  PoolApprovalStatus,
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

type HomePoolTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// A pool the coach hasn't approved can't be booked, so it never replaces an
// approved default. The family can switch once it's approved.
async function canBecomeDefault(
  tx: HomePoolTx,
  pool: { id: string; householdId: string; approvalStatus: PoolApprovalStatus },
): Promise<boolean> {
  if (pool.approvalStatus === "approved") return true;
  const approvedDefaults = await tx
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(
      and(
        eq(lessonLocations.householdId, pool.householdId),
        eq(lessonLocations.isDefaultHomePool, true),
        eq(lessonLocations.isActive, true),
        eq(lessonLocations.approvalStatus, "approved"),
        ne(lessonLocations.id, pool.id),
      ),
    )
    .limit(1);
  return approvedDefaults.length === 0;
}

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

// Pending/approved upcoming lessons at `poolId` grouped as the 409
// payload shape used by both PATCH (address change) and DELETE. Empty
// array when the pool is free to edit or hide.
async function loadBlockingLessons(poolId: string): Promise<HomePoolHideBlockedLesson[]> {
  const now = new Date();
  const rows = await db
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
  if (rows.length === 0) return [];
  const grouped = new Map<string, HomePoolHideBlockedLesson>();
  for (const row of rows) {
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
  return Array.from(grouped.values());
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

    // Step 1: Load every currently active pool so we can call Google
    // OUTSIDE the tx.
    const activePools = await db
      .select({
        id: lessonLocations.id,
        address: lessonLocations.address,
        city: lessonLocations.city,
        state: lessonLocations.state,
        zip: lessonLocations.zip,
        householdId: lessonLocations.householdId,
      })
      .from(lessonLocations)
      .where(eq(lessonLocations.isActive, true));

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

    // A real "address not routable" answer from Google: outbound returned
    // cells (one per pair) with every one marked routable=false. Only
    // this shape rejects the create — service outages and missing keys
    // go through the pending-with-flag fallback below. Must check inside
    // the `outbound.ok` branch so a failed outbound call never looks like
    // an unroutable address.
    if (
      outbound.ok &&
      otherWaypoints.length > 0 &&
      outbound.cells.length > 0 &&
      !outbound.cells.some((cell) => cell.routable)
    ) {
      res.status(422).json({
        error: "address_not_routable",
        detail: "Google couldn't find a driving route to this address. Check the street, city, state, and zip.",
      });
      return;
    }

    // When the matrix call failed (timeout, 5xx, parse, or no key on
    // dev/prod), we still create the pool so the parent isn't stuck
    // behind a transient outage. The pool lands as 'pending' with
    // drive_time_failed_at set, no drive-time rows are inserted, and
    // Jason's bell carries status='pending' so he reviews it manually.
    const driveTimeFailedReason: string | null = !outbound.ok
      ? outbound.failure.reason
      : !inbound.ok
        ? inbound.failure.reason
        : null;
    const driveTimeComputeFailed = driveTimeFailedReason !== null;

    // Step 3: compute min drive to shared (shown to the coach), then open
    // ONE transaction for pool + drive-time rows + audit + coach bell.
    const allCells: MatrixCell[] =
      outbound.ok && inbound.ok ? [...outbound.cells, ...inbound.cells] : [];
    const sharedDriveMinutes = outbound.ok
      ? outbound.cells
          .filter((cell) => cell.routable && sharedPoolIds.has(cell.toId))
          .map((cell) => cell.durationMinutes)
      : [];
    const minDrive = sharedDriveMinutes.length > 0 ? Math.min(...sharedDriveMinutes) : null;

    // The coach decides on every new pool, so nothing here can approve one.
    const approvalStatus = "pending" as const;

    const { inserted, coachCount } = await db.transaction(async (tx) => {
      const isDefault =
        body.isDefault &&
        (await canBecomeDefault(tx, { id: newPoolId, householdId, approvalStatus }));
      if (isDefault) {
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
          isDefaultHomePool: isDefault,
          approvalStatus,
          ...(driveTimeComputeFailed && {
            driveTimeFailedAt: new Date(),
            driveTimeFailedReason,
          }),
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
          ...(driveTimeComputeFailed && { driveTimeFailedReason }),
        },
      });

      // Coach bell — one row per active coach. The project is single-
      // coach in production today, but the test environment runs
      // multiple coach profiles and the LIMIT 1 pick was non-deterministic
      // across them. Fanning out gives every coach the bell so the list
      // stays in lockstep with the Pool requests card (which is a
      // household-wide read anyway), and a future second coach picks it
      // up automatically. Rows share the same payload + tag so the
      // mark-read sweep in approve/reject clears them together.
      const coachRows = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.role, "coach"), isNull(profiles.disabledAt)))
        .orderBy(asc(profiles.createdAt), asc(profiles.id));
      if (coachRows.length > 0) {
        await tx.insert(coachNotifications).values(
          coachRows.map((coach) => ({
            profileId: coach.id,
            category: "parent_pool_added" as const,
            urgency: "standard" as const,
            // Shape matches ParentPoolAddedPayload in
            // apps/api/src/services/notifications/types.ts. `kind` drives
            // renderPushBody's switch; `listTitle` is the short label the
            // bell list prefers over the push title. Missing either one
            // tanks the whole GET /coach/notifications parse — hence the
            // explicit fields.
            payload: {
              kind: "parent_pool_added",
              listTitle: "Home pool needs approval",
              householdId,
              poolId: newPoolId,
              poolName: body.name,
              status: approvalStatus,
              driveMinutes: minDrive,
            },
            clickUrl: `/coach/families/${householdId}`,
            tag: `parent-pool-added:${newPoolId}`,
          })),
        );
      }

      return { inserted: row, coachCount: coachRows.length };
    });

    const responseBody: ParentHomePoolCreateResponse = {
      pool: toApi(inserted),
      driveMinutesToNearestSharedPool: minDrive,
    };
    void coachCount;
    res.status(201).json(responseBody);
  }),
);

// PATCH /households/me/home-pools/:poolId — rename, flip default, or edit
// address. Name-only / default-only edits always go through. Address
// edits re-run the Google drive-time check: an approved pool within the
// limit stays approved, and everything else goes pending (a pool the coach
// hasn't approved can't become approved by editing it). Google unreachable
// also sets the drive-time failure flag. Upcoming lessons block address
// changes with 409 home_pool_address_change_blocked so the parent
// reschedules first.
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

    // Load the pool up front so we can detect what's actually changing
    // and 404 before any Google work on pools in other households.
    const existingRows = await db
      .select()
      .from(lessonLocations)
      .where(
        and(
          eq(lessonLocations.id, poolId),
          eq(lessonLocations.householdId, householdId),
        ),
      )
      .limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const nextAddress = body.address ?? existing.address;
    const nextCity = body.city ?? existing.city;
    const nextState = body.state ?? existing.state;
    const nextZip = body.zip ?? existing.zip;
    const addressChanged =
      nextAddress !== existing.address ||
      nextCity !== existing.city ||
      nextState !== existing.state ||
      nextZip !== existing.zip;

    // Name-only or default-only edit — short-circuit, no Google call.
    if (!addressChanged) {
      // Audit log stores metadata (poolId + which fields changed),
      // never the raw values. The body may still carry `address` etc.
      // that matched the existing row (addressChanged already proved
      // they didn't actually change) — filter it out here.
      const nameChanged = body.name !== undefined && body.name !== existing.name;

      const updated = await db.transaction(async (tx) => {
        const keepsCurrentDefault =
          body.isDefault === true && !(await canBecomeDefault(tx, { ...existing, householdId }));
        const nextIsDefault = keepsCurrentDefault ? undefined : body.isDefault;
        const fieldsChanged: string[] = [];
        if (nameChanged) fieldsChanged.push("name");
        if (nextIsDefault !== undefined && nextIsDefault !== existing.isDefaultHomePool) {
          fieldsChanged.push("isDefault");
        }
        if (nextIsDefault === true) {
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
            // Always set, so an edit that changes nothing is still a valid UPDATE.
            name: body.name ?? existing.name,
            ...(nextIsDefault !== undefined && { isDefaultHomePool: nextIsDefault }),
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
          payload: { poolId, fieldsChanged },
        });
        return rows[0] ?? null;
      });
      if (!updated) {
        res.status(404).json({ error: "Not found" });
        return;
      }
      res.json(toApi(updated));
      return;
    }

    // Address change path. Block if upcoming lessons still reference
    // this pool — parents reschedule/cancel first (or ask Jason).
    const blocking = await loadBlockingLessons(poolId);
    if (blocking.length > 0) {
      res.status(409).json({
        error: "home_pool_address_change_blocked",
        lessons: blocking,
      });
      return;
    }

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
        .where(and(eq(lessonLocations.isActive, true), ne(lessonLocations.id, poolId))),
    ]);
    const config = configRow[0];
    if (!config) {
      res.status(503).json({ error: "Availability config not found" });
      return;
    }

    const movedWaypoint = {
      id: poolId,
      address: `${nextAddress}, ${nextCity}, ${nextState} ${nextZip}`,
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
      : await service.computeMatrix([movedWaypoint], otherWaypoints);
    const inbound = otherWaypoints.length === 0
      ? { ok: true as const, cells: [] as MatrixCell[] }
      : await service.computeMatrix(otherWaypoints, [movedWaypoint]);

    // Hard reject only on a Google-confirmed no-route (same rule as POST).
    if (
      outbound.ok &&
      otherWaypoints.length > 0 &&
      outbound.cells.length > 0 &&
      !outbound.cells.some((cell) => cell.routable)
    ) {
      res.status(422).json({
        error: "address_not_routable",
        detail: "Google couldn't find a driving route to this address. Check the street, city, state, and zip.",
      });
      return;
    }

    const driveTimeFailedReason: string | null = !outbound.ok
      ? outbound.failure.reason
      : !inbound.ok
        ? inbound.failure.reason
        : null;
    const driveTimeComputeFailed = driveTimeFailedReason !== null;

    const sharedDriveMinutes = outbound.ok
      ? outbound.cells
          .filter((cell) => cell.routable && sharedPoolIds.has(cell.toId))
          .map((cell) => cell.durationMinutes)
      : [];
    const minDrive = sharedDriveMinutes.length > 0 ? Math.min(...sharedDriveMinutes) : null;
    const withinLimit =
      !driveTimeComputeFailed &&
      minDrive !== null &&
      minDrive <= config.maxFamilyPoolDriveMinutes;
    const nextApprovalStatus: "approved" | "pending" =
      withinLimit && existing.approvalStatus === "approved" ? "approved" : "pending";
    const allCells: MatrixCell[] =
      outbound.ok && inbound.ok ? [...outbound.cells, ...inbound.cells] : [];

    const { updated, coachCount } = await db.transaction(async (tx) => {
      const keepsCurrentDefault =
        body.isDefault === true &&
        !(await canBecomeDefault(tx, {
          id: poolId,
          householdId,
          approvalStatus: nextApprovalStatus,
        }));
      const nextIsDefault = keepsCurrentDefault ? undefined : body.isDefault;
      if (nextIsDefault === true) {
        await tx
          .update(lessonLocations)
          .set({ isDefaultHomePool: false })
          .where(
            and(
              eq(lessonLocations.householdId, householdId),
              eq(lessonLocations.isDefaultHomePool, true),
              eq(lessonLocations.isActive, true),
              ne(lessonLocations.id, poolId),
            ),
          );
      }

      // Stale rows for this pool (any direction) go first — the address
      // changed, so the old google minutes no longer apply. Manual
      // rows involving this pool are also dropped (the pair itself
      // changed meaning). The upsert below seeds fresh google rows.
      await tx
        .delete(poolDriveTimes)
        .where(
          sql`${poolDriveTimes.fromLocationId} = ${poolId} OR ${poolDriveTimes.toLocationId} = ${poolId}`,
        );

      const rows = await tx
        .update(lessonLocations)
        .set({
          ...(body.name !== undefined && { name: body.name }),
          ...(nextIsDefault !== undefined && { isDefaultHomePool: nextIsDefault }),
          address: nextAddress,
          city: nextCity,
          state: nextState,
          zip: nextZip,
          approvalStatus: nextApprovalStatus,
          // Fresh approval cycle — any prior reason no longer applies.
          approvalReason: null,
          driveTimeFailedAt: driveTimeComputeFailed ? new Date() : null,
          driveTimeFailedReason,
        })
        .where(
          and(
            eq(lessonLocations.id, poolId),
            eq(lessonLocations.householdId, householdId),
          ),
        )
        .returning();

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

      // Audit stores the field names that changed, plus the resulting
      // approval decision. Never the address values themselves — those
      // live in lesson_locations, not in the audit log.
      const fieldsChanged: string[] = ["address"];
      if (body.name !== undefined && body.name !== existing.name) {
        fieldsChanged.push("name");
      }
      if (nextIsDefault !== undefined && nextIsDefault !== existing.isDefaultHomePool) {
        fieldsChanged.push("isDefault");
      }
      await tx.insert(householdAuditLog).values({
        householdId,
        actorId: req.profile.id,
        action: "parent_home_pool_updated",
        payload: {
          poolId,
          fieldsChanged,
          approvalStatus: nextApprovalStatus,
          driveMinutesToNearestSharedPool: minDrive,
          ...(driveTimeComputeFailed && { driveTimeFailedReason }),
        },
      });

      // Coach bell when an edit lands as pending (parallel to the POST
      // flow). Auto-approved edits don't notify — same quiet behavior
      // Jason gets for the no-noise add path. Fans out to every active
      // coach so a future multi-coach world works without touching the
      // writer again; the single-coach case ships one row as before.
      let coachCount = 0;
      if (nextApprovalStatus === "pending") {
        const coachRows = await tx
          .select({ id: profiles.id })
          .from(profiles)
          .where(and(eq(profiles.role, "coach"), isNull(profiles.disabledAt)))
          .orderBy(asc(profiles.createdAt), asc(profiles.id));
        coachCount = coachRows.length;
        if (coachRows.length > 0) {
          const timestamp = Date.now();
          await tx.insert(coachNotifications).values(
            coachRows.map((coach) => ({
              profileId: coach.id,
              category: "parent_pool_added" as const,
              urgency: "standard" as const,
              // Matches the POST path's shape (ParentPoolAddedPayload).
              // PATCH only writes this row when the edit lands as
              // pending, so listTitle is fixed to the "needs approval"
              // voice.
              payload: {
                kind: "parent_pool_added",
                listTitle: "Home pool needs approval",
                householdId,
                poolId,
                poolName: rows[0]?.name ?? existing.name,
                status: nextApprovalStatus,
                driveMinutes: minDrive,
              },
              clickUrl: `/coach/families/${householdId}`,
              tag: `parent-pool-added:${poolId}:${timestamp}`,
            })),
          );
        }
      }

      return { updated: rows[0] ?? null, coachCount };
    });

    if (!updated) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    void coachCount;
    res.json(toApi(updated));
  }),
);

// DELETE /households/me/home-pools/:poolId — docs/plans/pool-delete.md.
//
// Decision tree:
//   - Upcoming lessons (pending/approved and starts_at >= now) → 409
//     home_pool_delete_blocked with the blocking lessons payload. Same
//     shape as the coach-hide 409; the error code changed so UI can
//     tell the two surfaces apart.
//   - Zero referencing lessons → hard DELETE the lesson_locations row.
//     pool_drive_times rows cascade via their FKs (ADR 044 migration
//     0115); no other cleanup is needed.
//   - Past-only lessons → keep a stub row so lessons.location_id joins
//     still render the pool name, but scrub the address + city + state
//     + zip to empty strings, null the approval / drive-time reason
//     fields, clear the default + active flags, and set deleted_at.
//     Explicitly delete pool_drive_times rows for this pool so the
//     coach's drive-times table stops reporting the stub.
//
// Also:
//   - Any still-unread parent_pool_added bells for this pool get
//     read_at set in the same tx, so a parent who deletes their
//     pending pool doesn't leave Jason with a stale request.
//   - Audit action parent_home_pool_deleted with mode ('hard' | 'stub').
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

    // 404 before the blocking-lessons check so other households never
    // learn whether their pool id guesses hit a real pool.
    const existing = await db
      .select({ id: lessonLocations.id })
      .from(lessonLocations)
      .where(
        and(
          eq(lessonLocations.id, poolId),
          eq(lessonLocations.householdId, householdId),
        ),
      )
      .limit(1);
    if (!existing[0]) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const blocking = await loadBlockingLessons(poolId);
    if (blocking.length > 0) {
      res.status(409).json({
        error: "home_pool_delete_blocked",
        lessons: blocking,
      });
      return;
    }

    const result = await db.transaction(async (tx) => {
      // Any lesson rows (past OR upcoming) still referencing the pool.
      // Blocking already ruled out upcoming; this count distinguishes
      // "no lessons at all" (hard delete) from "past-only" (stub).
      const pastLessonCount = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(lessons)
        .where(eq(lessons.locationId, poolId));
      const hasHistory = Number(pastLessonCount[0]?.count ?? 0) > 0;

      // Close any still-unread parent_pool_added bells for this pool.
      // Runs before the pool row changes so the sweep's WHERE still
      // finds payload->>'poolId' = $poolId regardless of hard/stub.
      await tx
        .update(coachNotifications)
        .set({ readAt: new Date() })
        .where(
          and(
            eq(coachNotifications.category, "parent_pool_added"),
            sql`${coachNotifications.readAt} IS NULL`,
            sql`${coachNotifications.payload}->>'poolId' = ${poolId}`,
          ),
        );

      if (!hasHistory) {
        // Hard delete. pool_drive_times rows cascade via their FKs.
        const deleted = await tx
          .delete(lessonLocations)
          .where(
            and(
              eq(lessonLocations.id, poolId),
              eq(lessonLocations.householdId, householdId),
            ),
          )
          .returning({ id: lessonLocations.id });
        if (!deleted[0]) return null;
        await tx.insert(householdAuditLog).values({
          householdId,
          actorId: req.profile.id,
          action: "parent_home_pool_deleted",
          payload: { poolId, mode: "hard" },
        });
        return { mode: "hard" as const };
      }

      // Past-only path: scrub to a stub. Drive-time rows go explicitly
      // so the coach drive-times table drops the pair.
      await tx
        .delete(poolDriveTimes)
        .where(
          sql`${poolDriveTimes.fromLocationId} = ${poolId} OR ${poolDriveTimes.toLocationId} = ${poolId}`,
        );
      const rows = await tx
        .update(lessonLocations)
        .set({
          address: "",
          city: "",
          state: "",
          zip: "",
          // A deleted pool has no approval workflow state anymore —
          // reset to the schema default so a pool deleted while
          // pending or rejected doesn't carry that stale label.
          approvalStatus: "approved",
          approvalReason: null,
          driveTimeFailedAt: null,
          driveTimeFailedReason: null,
          isActive: false,
          isDefaultHomePool: false,
          deletedAt: new Date(),
        })
        .where(
          and(
            eq(lessonLocations.id, poolId),
            eq(lessonLocations.householdId, householdId),
          ),
        )
        .returning({ id: lessonLocations.id });
      if (!rows[0]) return null;
      await tx.insert(householdAuditLog).values({
        householdId,
        actorId: req.profile.id,
        action: "parent_home_pool_deleted",
        payload: { poolId, mode: "stub" },
      });
      return { mode: "stub" as const };
    });

    if (!result) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.status(204).end();
  }),
);
