// Coach-facing CRUD for a family's home pools (ADR 040).
//
// Home pools are household-scoped lesson_locations rows (household_id IS NOT
// NULL). Parents are read-only via GET /locations. Only a coach may add,
// edit, flip the default flag, or hide a home pool. Hide is a soft-delete
// (is_active = false) and refuses to flip while upcoming lessons still
// reference the pool — the 409 body carries the blocking lessons so the UI
// can list them and Jason can reschedule by hand. No auto-move: home pools
// never carry closures, so there is no natural replacement to jump to.
//
// The resolver (packages/shared/src/lib/resolveDefaultPool.ts) short-circuits
// to a family's default home pool before the shared-pool fallback runs, so
// setting the flag here is the only step needed for preselect to flip.
//
// Invariants enforced by the schema (migration 0111):
//   - is_default_home_pool may be true only on rows with a non-null
//     household_id (CHECK constraint)
//   - at most one active default home pool per household (partial unique
//     index on (household_id) WHERE is_default_home_pool AND is_active)

import { Router } from "express";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import type {
  ApproveParentHomePoolBody,
  CoachPendingHomePool,
  CoachPendingHomePoolsResponse,
  CreateHomePoolBody,
  HomePoolHideBlockedLesson,
  LessonLocation,
  PatchHomePoolBody,
  RejectParentHomePoolBody,
} from "@swim-app/shared";
import {
  ApproveParentHomePoolBodySchema,
  CreateHomePoolBodySchema,
  PatchHomePoolBodySchema,
  RejectParentHomePoolBodySchema,
  resolveDefaultPool,
  todayLA,
} from "@swim-app/shared";
import { enqueueParentHomePoolDecidedEmail } from "../services/emails/parentHomePoolDecidedOutbox";
import { getEnv } from "../lib/env";
import { db } from "../db/client";
import {
  coachNotifications,
  households,
  householdAuditLog,
  lessonLocations,
  lessons,
  lessonSwimmers,
  poolClosures,
  poolClosuresYearly,
  poolDriveTimes,
  swimmers,
} from "../db/schema";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import { recomputePoolDriveTimes } from "../services/driveTimes/compute";

export const coachHomePoolsRouter = Router();

const HouseholdIdParamsSchema = z.object({ id: z.string().uuid() });
const HomePoolIdParamsSchema = z.object({
  id: z.string().uuid(),
  poolId: z.string().uuid(),
});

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

// Pending/approved lessons at `poolId` whose start is still in the
// future, grouped by lesson with swimmer first names attached. Matches
// the parent-side loadBlockingLessons; shared shape is the
// HomePoolHideBlockedLesson schema. Empty array = free to delete.
async function loadBlockingLessons(poolId: string): Promise<HomePoolHideBlockedLesson[]> {
  const now = new Date();
  const blocking = await db
    .select({
      lessonId: lessons.id,
      startsAt: lessons.startsAt,
    })
    .from(lessons)
    .where(
      and(
        eq(lessons.locationId, poolId),
        gte(lessons.startsAt, now),
        inArray(lessons.status, ["pending", "approved"]),
      ),
    )
    .orderBy(asc(lessons.startsAt));
  if (blocking.length === 0) return [];
  const lessonIds = blocking.map((row) => row.lessonId);
  const swimmerRows = await db
    .select({
      lessonId: lessonSwimmers.lessonId,
      firstName: swimmers.firstName,
    })
    .from(lessonSwimmers)
    .innerJoin(swimmers, eq(swimmers.id, lessonSwimmers.swimmerId))
    .where(inArray(lessonSwimmers.lessonId, lessonIds));
  const nameByLesson = new Map<string, string[]>();
  for (const row of swimmerRows) {
    const list = nameByLesson.get(row.lessonId) ?? [];
    list.push(row.firstName);
    nameByLesson.set(row.lessonId, list);
  }
  return blocking.map((row) => ({
    lessonId: row.lessonId,
    startsAt: row.startsAt.toISOString(),
    swimmerFirstNames: nameByLesson.get(row.lessonId) ?? [],
  }));
}

async function requireHouseholdExists(householdId: string): Promise<boolean> {
  const rows = await db
    .select({ id: households.id })
    .from(households)
    .where(eq(households.id, householdId))
    .limit(1);
  return rows.length > 0;
}

// GET /coach/home-pools/pending — dashboard-wide list of pending home
// pools across every household. Each item carries the household name,
// pool name + short address, and a pre-resolved drive time from the
// coach's default shared pool for today LA. The default pool is the
// first open shared pool today, resolved via the shared helper against
// one-off + yearly closures. `driveMinutes` is null when the stored
// matrix row is missing OR the pool's own `driveTimeFailedAt` is set
// OR no shared pool survives today's closures — the coach dashboard
// renders "Drive time unavailable" in all three cases.
coachHomePoolsRouter.get(
  "/home-pools/pending",
  validate({}),
  asyncHandler(async (_req, res) => {
    // Shared pools alone: home pools never route the "default pool"
    // fallback, and the dashboard copy says "from Jason's default
    // shared pool". Keep home pools out of the resolver input.
    const sharedPools = await db
      .select({
        id: lessonLocations.id,
        name: lessonLocations.name,
        isActive: lessonLocations.isActive,
        priority: lessonLocations.priority,
        createdAt: lessonLocations.createdAt,
      })
      .from(lessonLocations)
      .where(
        and(
          isNull(lessonLocations.householdId),
          eq(lessonLocations.isActive, true),
        ),
      );

    const [oneOffClosureRows, yearlyClosureRows, pendingRows] = await Promise.all([
      db
        .select({
          locationId: poolClosures.locationId,
          startDate: poolClosures.startDate,
          endDate: poolClosures.endDate,
        })
        .from(poolClosures)
        .innerJoin(
          lessonLocations,
          eq(lessonLocations.id, poolClosures.locationId),
        )
        .where(
          and(
            isNull(lessonLocations.householdId),
            eq(lessonLocations.isActive, true),
          ),
        ),
      db
        .select({
          locationId: poolClosuresYearly.locationId,
          startMonth: poolClosuresYearly.startMonth,
          startDay: poolClosuresYearly.startDay,
          endMonth: poolClosuresYearly.endMonth,
          endDay: poolClosuresYearly.endDay,
        })
        .from(poolClosuresYearly)
        .innerJoin(
          lessonLocations,
          eq(lessonLocations.id, poolClosuresYearly.locationId),
        )
        .where(
          and(
            isNull(lessonLocations.householdId),
            eq(lessonLocations.isActive, true),
          ),
        ),
      db
        .select({
          poolId: lessonLocations.id,
          poolName: lessonLocations.name,
          address: lessonLocations.address,
          city: lessonLocations.city,
          householdId: lessonLocations.householdId,
          householdName: households.name,
          createdAt: lessonLocations.createdAt,
          driveTimeFailedAt: lessonLocations.driveTimeFailedAt,
        })
        .from(lessonLocations)
        .innerJoin(households, eq(households.id, lessonLocations.householdId))
        .where(
          and(
            isNotNull(lessonLocations.householdId),
            eq(lessonLocations.isActive, true),
            eq(lessonLocations.approvalStatus, "pending"),
            // docs/plans/pool-delete.md: deleted stubs carry
            // is_active=false already, but stack the deleted_at filter
            // too so a future accidental "hide a stub by flipping
            // is_active back on" can't resurrect it on this list.
            isNull(lessonLocations.deletedAt),
          ),
        )
        .orderBy(asc(lessonLocations.createdAt)),
    ]);

    const today = todayLA();
    const defaultSharedPoolId = resolveDefaultPool({
      pools: sharedPools.map((pool) => ({
        id: pool.id,
        isActive: pool.isActive,
        isHomePool: false,
        isDefaultHomePool: false,
        priority: pool.priority,
        createdAt: pool.createdAt.toISOString(),
      })),
      oneOffClosures: oneOffClosureRows,
      yearlyClosures: yearlyClosureRows,
      forDateLA: today,
    });
    const defaultSharedPool =
      defaultSharedPoolId === null
        ? null
        : (sharedPools.find((pool) => pool.id === defaultSharedPoolId) ?? null);

    // Drive-time matrix lookup: one SELECT for every pending pool paired
    // with the resolved default. Skipped when no default survives today's
    // closures — every item will land with driveMinutes: null anyway.
    const driveMinutesByPool = new Map<string, number>();
    if (defaultSharedPool !== null && pendingRows.length > 0) {
      const poolIds = pendingRows.map((row) => row.poolId);
      const driveRows = await db
        .select({
          fromLocationId: poolDriveTimes.fromLocationId,
          minutes: poolDriveTimes.minutes,
        })
        .from(poolDriveTimes)
        .where(
          and(
            inArray(poolDriveTimes.fromLocationId, poolIds),
            eq(poolDriveTimes.toLocationId, defaultSharedPool.id),
          ),
        );
      for (const row of driveRows) {
        driveMinutesByPool.set(row.fromLocationId, row.minutes);
      }
    }

    const items: CoachPendingHomePool[] = pendingRows.map((row) => {
      const minutes = driveMinutesByPool.get(row.poolId);
      const driveTimeAvailable =
        defaultSharedPool !== null &&
        row.driveTimeFailedAt === null &&
        minutes !== undefined;
      return {
        poolId: row.poolId,
        poolName: row.poolName,
        address: row.address,
        city: row.city,
        householdId: row.householdId!,
        householdName: row.householdName,
        createdAt: row.createdAt.toISOString(),
        driveMinutes: driveTimeAvailable ? minutes! : null,
        defaultSharedPoolName: driveTimeAvailable ? defaultSharedPool!.name : null,
      };
    });

    const body: CoachPendingHomePoolsResponse = { items };
    res.json(body);
  }),
);

// GET /coach/households/:id/home-pools — all home pools (active + hidden) for
// the family. Sorted by (is_active DESC, created_at ASC) so the live pools
// render first and hidden pools slot into the Hidden collapser in order.
coachHomePoolsRouter.get(
  "/households/:id/home-pools",
  validate({ params: HouseholdIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: householdId } = req.params as { id: string };
    if (!(await requireHouseholdExists(householdId))) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const rows = await db
      .select()
      .from(lessonLocations)
      .where(eq(lessonLocations.householdId, householdId))
      .orderBy(desc(lessonLocations.isActive), asc(lessonLocations.createdAt));

    res.json(rows.map(toApi));
  }),
);

// POST /coach/households/:id/home-pools — add a home pool. If `isDefault`,
// flip any previous default off in the same transaction (the partial unique
// index would otherwise reject the insert).
coachHomePoolsRouter.post(
  "/households/:id/home-pools",
  validate({ params: HouseholdIdParamsSchema, body: CreateHomePoolBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: householdId } = req.params as { id: string };
    const body = req.body as CreateHomePoolBody;

    if (!(await requireHouseholdExists(householdId))) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const created = await db.transaction(async (tx) => {
      if (body.isDefault) {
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
          name: body.name,
          address: body.address,
          city: body.city,
          state: body.state,
          zip: body.zip,
          householdId,
          isActive: true,
          // Home pools don't participate in shared-pool priority ordering;
          // keep the sentinel so joined sorts land them after shared pools.
          priority: 999,
          isDefaultHomePool: body.isDefault,
        })
        .returning();

      await tx.insert(householdAuditLog).values({
        householdId,
        actorId: req.profile.id,
        action: "home_pool_created",
        payload: { poolId: rows[0]!.id, isDefault: body.isDefault },
      });

      return rows[0]!;
    });

    // ADR 044: Google is called AFTER the tx commits. The pool is live
    // either way; failure just sets drive_time_failed_at so the UI can
    // offer a retry chip.
    await recomputePoolDriveTimes(created.id);

    res.status(201).json(toApi(created));
  }),
);

// PATCH /coach/households/:id/home-pools/:poolId — edit any combination of
// name, address, isDefault. Confirms the target row still belongs to the
// household.
//
// Hide and unhide are NOT handled here. Hide goes through DELETE so the
// blocking-lesson check lives in one place; unhide goes through POST
// /unhide. Keeping them off this route means the schema cannot be used to
// flip is_active to false and bypass the hide guard.
coachHomePoolsRouter.patch(
  "/households/:id/home-pools/:poolId",
  validate({ params: HomePoolIdParamsSchema, body: PatchHomePoolBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: householdId, poolId } = req.params as {
      id: string;
      poolId: string;
    };
    const body = req.body as PatchHomePoolBody;

    if (!(await requireHouseholdExists(householdId))) {
      res.status(404).json({ error: "Not found" });
      return;
    }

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
          ...(body.address !== undefined && { address: body.address }),
          ...(body.city !== undefined && { city: body.city }),
          ...(body.state !== undefined && { state: body.state }),
          ...(body.zip !== undefined && { zip: body.zip }),
          ...(body.isDefault !== undefined && { isDefaultHomePool: body.isDefault }),
        })
        .where(
          and(
            eq(lessonLocations.id, poolId),
            eq(lessonLocations.householdId, householdId),
          ),
        )
        .returning();

      // Audit stores only the field names that actually changed, never
      // the address values. The current row's address lives in
      // lesson_locations; the audit log is for structural metadata.
      const priorRow = existing[0]!;
      const fieldsChanged: string[] = [];
      if (body.name !== undefined && body.name !== priorRow.name) fieldsChanged.push("name");
      const addressFieldChanged =
        (body.address !== undefined && body.address !== priorRow.address) ||
        (body.city !== undefined && body.city !== priorRow.city) ||
        (body.state !== undefined && body.state !== priorRow.state) ||
        (body.zip !== undefined && body.zip !== priorRow.zip);
      if (addressFieldChanged) fieldsChanged.push("address");
      if (
        body.isDefault !== undefined &&
        body.isDefault !== priorRow.isDefaultHomePool
      ) {
        fieldsChanged.push("isDefault");
      }

      await tx.insert(householdAuditLog).values({
        householdId,
        actorId: req.profile.id,
        action: "home_pool_updated",
        payload: { poolId, fieldsChanged },
      });

      return rows[0] ?? null;
    });

    if (!updated) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    // ADR 044: any address-shape change invalidates drive-time rows
    // touching this pool. Name-only / default-flag edits skip Google.
    const addressChanged =
      body.address !== undefined ||
      body.city !== undefined ||
      body.state !== undefined ||
      body.zip !== undefined;
    if (addressChanged) {
      await recomputePoolDriveTimes(updated.id);
    }

    res.json(toApi(updated));
  }),
);

// POST /coach/households/:id/home-pools/:poolId/unhide — flip is_active back
// to true. Separate from PATCH so the schema can't be used to hide a pool
// without the DELETE-side blocking-lesson check. No-op (still 200) when the
// pool is already visible.
coachHomePoolsRouter.post(
  "/households/:id/home-pools/:poolId/unhide",
  validate({ params: HomePoolIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: householdId, poolId } = req.params as {
      id: string;
      poolId: string;
    };

    if (!(await requireHouseholdExists(householdId))) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const rows = await tx
        .update(lessonLocations)
        .set({ isActive: true })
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
        action: "home_pool_unhidden",
        payload: { poolId },
      });

      return rows[0];
    });

    if (!result) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json(toApi(result));
  }),
);

// DELETE /coach/households/:id/home-pools/:poolId — soft-delete. Hides the
// pool (is_active = false) and clears the default flag so the partial unique
// index is free for a future pool. Refuses with 409 when any lesson in the
// future (or in-progress) still references the pool: the UI shows that list
// and Jason reschedules by hand before retrying. No auto-move (home pools
// have no natural replacement — they're the family's specific pool).
coachHomePoolsRouter.delete(
  "/households/:id/home-pools/:poolId",
  validate({ params: HomePoolIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: householdId, poolId } = req.params as {
      id: string;
      poolId: string;
    };

    if (!(await requireHouseholdExists(householdId))) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const now = new Date();
    const result = await db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: lessonLocations.id, isActive: lessonLocations.isActive })
        .from(lessonLocations)
        .where(
          and(
            eq(lessonLocations.id, poolId),
            eq(lessonLocations.householdId, householdId),
          ),
        )
        .limit(1);
      if (!existing[0]) return { kind: "not_found" as const };

      // Any lesson at this pool whose start is still in the future (or hasn't
      // been canceled/declined/completed) blocks the hide.
      const blocking = await tx
        .select({
          lessonId: lessons.id,
          startsAt: lessons.startsAt,
          status: lessons.status,
        })
        .from(lessons)
        .where(
          and(
            eq(lessons.locationId, poolId),
            gte(lessons.startsAt, now),
            inArray(lessons.status, ["pending", "approved"]),
          ),
        )
        .orderBy(asc(lessons.startsAt));

      if (blocking.length > 0) {
        const lessonIds = blocking.map((row) => row.lessonId);
        const swimmerRows = await tx
          .select({
            lessonId: lessonSwimmers.lessonId,
            firstName: swimmers.firstName,
          })
          .from(lessonSwimmers)
          .innerJoin(swimmers, eq(swimmers.id, lessonSwimmers.swimmerId))
          .where(inArray(lessonSwimmers.lessonId, lessonIds));

        const nameByLesson = new Map<string, string[]>();
        for (const row of swimmerRows) {
          const list = nameByLesson.get(row.lessonId) ?? [];
          list.push(row.firstName);
          nameByLesson.set(row.lessonId, list);
        }

        const lessonsOut: HomePoolHideBlockedLesson[] = blocking.map((row) => ({
          lessonId: row.lessonId,
          startsAt: row.startsAt.toISOString(),
          swimmerFirstNames: nameByLesson.get(row.lessonId) ?? [],
        }));
        return { kind: "blocked" as const, lessons: lessonsOut };
      }

      await tx
        .update(lessonLocations)
        .set({ isActive: false, isDefaultHomePool: false })
        .where(
          and(
            eq(lessonLocations.id, poolId),
            eq(lessonLocations.householdId, householdId),
          ),
        );

      await tx.insert(householdAuditLog).values({
        householdId,
        actorId: req.profile.id,
        action: "home_pool_hidden",
        payload: { poolId },
      });

      return { kind: "ok" as const };
    });

    if (result.kind === "not_found") {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (result.kind === "blocked") {
      res.status(409).json({
        error: "home_pool_hide_blocked",
        lessons: result.lessons,
      });
      return;
    }
    res.status(204).end();
  }),
);

// POST /coach/households/:id/home-pools/:poolId/approve — ADR 044. Flip a
// 'pending' parent-added home pool to 'approved' (also clears any prior
// 'rejected' state so Jason can undo a reject). The family gets a
// `parent_home_pool_decided` email in the same tx as the audit row.
coachHomePoolsRouter.post(
  "/households/:id/home-pools/:poolId/approve",
  validate({ params: HomePoolIdParamsSchema, body: ApproveParentHomePoolBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: householdId, poolId } = req.params as {
      id: string;
      poolId: string;
    };
    const body = req.body as ApproveParentHomePoolBody;

    if (!(await requireHouseholdExists(householdId))) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const siteUrl = getEnv().siteUrl;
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

      const rows = await tx
        .update(lessonLocations)
        .set({
          approvalStatus: "approved",
          approvalReason: null,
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
        action: "parent_home_pool_approved",
        payload: { poolId, reason: body.reason ?? null },
      });

      await enqueueParentHomePoolDecidedEmail(tx, {
        householdId,
        decision: "approved",
        poolName: rows[0]!.name,
        reason: body.reason ?? null,
        siteUrl,
      });

      // Mark the matching parent_pool_added bell(s) read so the row
      // doesn't linger in the coach's notification list after Jason
      // has handled it. Match by category + payload.poolId; readAt is
      // skipped when already set so we don't rewrite history on a
      // re-approve. Same-tx so the status flip and the bell sweep
      // commit together.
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

      return rows[0] ?? null;
    });

    if (!updated) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    // ADR 044: pool landed in 'pending' because the drive-time
    // compute failed at create time → it has no pool_drive_times
    // rows and drive_time_failed_at is set. Approving alone would
    // leave the slot engine falling back to the 30-min default and
    // the retry chip visible on /coach/availability?tab=pools. Re-run the single-pool
    // recompute after the tx commits (never inside — ADR 044 keeps
    // Google I/O off the hot txn path). Scope by the failure flag
    // so pools approved for the "beyond the limit" reason (rows
    // already exist) don't pay for a redundant matrix call. Re-read
    // the pool after recompute so the response reflects the fresh
    // driveTimeFailedAt state (recomputePoolDriveTimes clears the
    // flag on success).
    if (updated.driveTimeFailedAt !== null) {
      await recomputePoolDriveTimes(updated.id);
      const refreshedRows = await db
        .select()
        .from(lessonLocations)
        .where(eq(lessonLocations.id, updated.id))
        .limit(1);
      if (refreshedRows[0]) {
        res.json(toApi(refreshedRows[0]));
        return;
      }
    }

    res.json(toApi(updated));
  }),
);

// POST /coach/households/:id/home-pools/:poolId/reject — flip to 'rejected'
// with a required reason. Family gets the same email event with
// decision='rejected' + the reason verbatim.
coachHomePoolsRouter.post(
  "/households/:id/home-pools/:poolId/reject",
  validate({ params: HomePoolIdParamsSchema, body: RejectParentHomePoolBodySchema }),
  asyncHandler(async (req, res) => {
    const { id: householdId, poolId } = req.params as {
      id: string;
      poolId: string;
    };
    const body = req.body as RejectParentHomePoolBody;

    if (!(await requireHouseholdExists(householdId))) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const siteUrl = getEnv().siteUrl;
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

      const rows = await tx
        .update(lessonLocations)
        .set({
          approvalStatus: "rejected",
          approvalReason: body.reason,
          // A rejected pool should not be the family's default anymore.
          isDefaultHomePool: false,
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
        action: "parent_home_pool_rejected",
        payload: { poolId, reason: body.reason },
      });

      await enqueueParentHomePoolDecidedEmail(tx, {
        householdId,
        decision: "rejected",
        poolName: rows[0]!.name,
        reason: body.reason,
        siteUrl,
      });

      // Same sweep as the approve path: mark any pending
      // parent_pool_added bell for this pool as read so a handled
      // request stops surfacing in the coach bell list.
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

      return rows[0] ?? null;
    });

    if (!updated) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json(toApi(updated));
  }),
);

// POST /coach/households/:id/home-pools/:poolId/delete —
// docs/plans/pool-delete.md commit 4. Same decision tree as the
// parent-side DELETE:
//   - Upcoming lessons → 409 home_pool_delete_blocked.
//   - Zero referencing lessons → hard delete; pool_drive_times
//     cascades via the ADR 044 FKs.
//   - Past-only lessons → scrub to a stub row so lesson-history joins
//     render the pool name; drive-time rows explicitly dropped.
// Plus two coach-only concerns:
//   - Enqueue a parent_home_pool_decided outbox email with
//     decision='removed' so the family hears about it.
//   - Sweep any still-unread parent_pool_added bells for the pool so
//     the Pool requests card / bell list / dashboard count all drop
//     the row in the same tx as the state change.
// Runs as POST, not DELETE, so the existing DELETE-as-hide endpoint
// (ADR 040) stays wired for future hide/unhide affordances; the UI
// will surface Delete only for home pools today.
coachHomePoolsRouter.post(
  "/households/:id/home-pools/:poolId/delete",
  validate({ params: HomePoolIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: householdId, poolId } = req.params as {
      id: string;
      poolId: string;
    };

    if (!(await requireHouseholdExists(householdId))) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const existing = await db
      .select({ id: lessonLocations.id, name: lessonLocations.name })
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
    const poolName = existing[0].name;

    const blocking = await loadBlockingLessons(poolId);
    if (blocking.length > 0) {
      res.status(409).json({
        error: "home_pool_delete_blocked",
        lessons: blocking,
      });
      return;
    }

    const siteUrl = getEnv().siteUrl;
    const result = await db.transaction(async (tx) => {
      const pastLessonCount = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(lessons)
        .where(eq(lessons.locationId, poolId));
      const hasHistory = Number(pastLessonCount[0]?.count ?? 0) > 0;

      // Close any still-unread parent_pool_added bells for this pool,
      // same sweep the approve/reject path landed in a5e7772. Runs
      // before the row state change so the WHERE on payload->>poolId
      // matches regardless of hard-vs-stub below.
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

      // Email the family inside the same tx as the state change — same
      // pattern as approve/reject, so a rollback doesn't leak a
      // decided-but-not-persisted email.
      await enqueueParentHomePoolDecidedEmail(tx, {
        householdId,
        decision: "removed",
        poolName,
        reason: null,
        siteUrl,
      });

      if (!hasHistory) {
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
          action: "coach_home_pool_deleted",
          payload: { poolId, mode: "hard" },
        });
        return { mode: "hard" as const };
      }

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
        action: "coach_home_pool_deleted",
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
