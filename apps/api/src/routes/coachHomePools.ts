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
import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import type {
  CreateHomePoolBody,
  HomePoolHideBlockedLesson,
  LessonLocation,
  PatchHomePoolBody,
} from "@swim-app/shared";
import {
  CreateHomePoolBodySchema,
  PatchHomePoolBodySchema,
} from "@swim-app/shared";
import { db } from "../db/client";
import {
  households,
  householdAuditLog,
  lessonLocations,
  lessons,
  lessonSwimmers,
  swimmers,
} from "../db/schema";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";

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
  };
}

async function requireHouseholdExists(householdId: string): Promise<boolean> {
  const rows = await db
    .select({ id: households.id })
    .from(households)
    .where(eq(households.id, householdId))
    .limit(1);
  return rows.length > 0;
}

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

      await tx.insert(householdAuditLog).values({
        householdId,
        actorId: req.profile.id,
        action: "home_pool_updated",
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
