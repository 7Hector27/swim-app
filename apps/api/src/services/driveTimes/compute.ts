// Orchestrates calls to the DriveTimeService (ADR 044) + persistence of
// pool_drive_times rows and lesson_locations failure flags. Public API:
//   - computeAgainstActivePools(newPool)
//   - recalculateAllDriveTimes()
//   - persistSuccessfulCells(cells)
//   - markPoolDriveTimeFailure(poolId, failure)
//
// **Never** call these inside an open transaction. The whole point of
// splitting the service out is to keep Google I/O off the hot txn path
// (ADR 044 constraint). Route handlers compute first, then open the
// transaction that persists both the pool and the resulting rows.

import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "../../db/client";
import { lessonLocations, poolDriveTimes } from "../../db/schema";
import { getDriveTimeService } from "./index";
import type { MatrixCell, MatrixFailure, MatrixResult, PoolWaypoint } from "./types";

export interface PoolForCompute {
  id: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  householdId: string | null;
}

export function buildAddress(row: PoolForCompute): string {
  return `${row.address}, ${row.city}, ${row.state} ${row.zip}`;
}

function toWaypoint(row: PoolForCompute): PoolWaypoint {
  return { id: row.id, address: buildAddress(row) };
}

// Load every active pool the drive-time grid should know about. Shared +
// home pools. Inactive pools keep their rows per ADR 044 but we don't
// compute new rows for them. Parent-added 'pending' pools ARE included
// — slot queries skip them for booking, but drive times are still
// recomputed if addresses change.
export async function loadActivePoolsForCompute(): Promise<PoolForCompute[]> {
  return db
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
}

// Compute drive times for a newly added or edited pool against every
// OTHER active pool, in both directions. Two matrix calls, ~2(N-1)
// elements total — well within the 400/request cap for realistic N.
//
// Returns a MatrixResult the caller uses to decide whether to persist
// rows (ok) or flag the pool with a failure (error). Shared pools whose
// address lookup fails keep existing rows and set drive_time_failed_at.
// Parent-added pools should 422 on failure before inserting anything.
export async function computeAgainstActivePools(
  newPool: PoolForCompute,
): Promise<MatrixResult> {
  const others = await loadOtherActivePools(newPool.id);
  if (others.length === 0) return { ok: true, cells: [] };

  const service = getDriveTimeService();
  const outbound = await service.computeMatrix([toWaypoint(newPool)], others.map(toWaypoint));
  if (!outbound.ok) return outbound;
  const inbound = await service.computeMatrix(others.map(toWaypoint), [toWaypoint(newPool)]);
  if (!inbound.ok) return inbound;

  return { ok: true, cells: [...outbound.cells, ...inbound.cells] };
}

// Recompute drive times across every active pool. Used by the coach
// "Recalculate drive times" action and the one-time backfill. Manual
// rows are preserved on two levels: (1) pairs with an existing manual
// row are NEVER sent to Google (saves the API call + makes the intent
// obvious) and (2) persistSuccessfulCells wouldn't overwrite them even
// if they slipped through (belt-and-suspenders).
//
// When NO manual rows exist we send a single cross-product matrix for
// efficiency. When some manual rows exist we fire one matrix call per
// origin with only the non-manual destinations — skipping the origin
// entirely if all its outgoing pairs are manual.
export async function recalculateAllDriveTimes(): Promise<MatrixResult> {
  const pools = await loadActivePoolsForCompute();
  if (pools.length < 2) return { ok: true, cells: [] };
  const service = getDriveTimeService();

  const manualRows = await db
    .select({
      from: poolDriveTimes.fromLocationId,
      to: poolDriveTimes.toLocationId,
    })
    .from(poolDriveTimes)
    .where(eq(poolDriveTimes.source, "manual"));
  const manualKeys = new Set(
    manualRows.map((row) => `${row.from}|${row.to}`),
  );

  if (manualKeys.size === 0) {
    const waypoints = pools.map(toWaypoint);
    return service.computeMatrix(waypoints, waypoints);
  }

  const cells: MatrixCell[] = [];
  for (const originPool of pools) {
    const destPools = pools.filter(
      (dest) =>
        dest.id !== originPool.id &&
        !manualKeys.has(`${originPool.id}|${dest.id}`),
    );
    if (destPools.length === 0) continue;
    const result = await service.computeMatrix(
      [toWaypoint(originPool)],
      destPools.map(toWaypoint),
    );
    if (!result.ok) return result;
    cells.push(...result.cells);
  }
  return { ok: true, cells };
}

// Persist google-sourced cells. Routable cells get upserted with
// source='google'; unroutable cells are skipped (missing pair → slot
// engine 30-min fallback). Manual rows are NEVER overwritten — this is
// also enforced by excluding source='manual' rows from the upsert.
export async function persistSuccessfulCells(
  cells: MatrixCell[],
): Promise<void> {
  const routable = cells.filter((cell) => cell.routable && cell.fromId !== cell.toId);
  if (routable.length === 0) return;

  await db.transaction(async (tx) => {
    // Find existing manual rows for the affected pairs so we don't
    // overwrite them with a google row.
    const pairs = routable.map((cell) => ({ from: cell.fromId, to: cell.toId }));
    const manualRows = await tx
      .select({
        fromLocationId: poolDriveTimes.fromLocationId,
        toLocationId: poolDriveTimes.toLocationId,
      })
      .from(poolDriveTimes)
      .where(
        and(
          inArray(
            poolDriveTimes.fromLocationId,
            Array.from(new Set(pairs.map((p) => p.from))),
          ),
          inArray(
            poolDriveTimes.toLocationId,
            Array.from(new Set(pairs.map((p) => p.to))),
          ),
          eq(poolDriveTimes.source, "manual"),
        ),
      );
    const manualKeys = new Set(
      manualRows.map((row) => `${row.fromLocationId}|${row.toLocationId}`),
    );

    for (const cell of routable) {
      if (manualKeys.has(`${cell.fromId}|${cell.toId}`)) continue;
      await tx
        .insert(poolDriveTimes)
        .values({
          fromLocationId: cell.fromId,
          toLocationId: cell.toId,
          minutes: cell.durationMinutes,
          source: "google",
        })
        .onConflictDoUpdate({
          target: [poolDriveTimes.fromLocationId, poolDriveTimes.toLocationId],
          set: {
            minutes: cell.durationMinutes,
            source: "google",
            computedAt: new Date(),
          },
          // Preserve any manual row that races in between the SELECT and
          // this upsert.
          setWhere: sql`${poolDriveTimes.source} = 'google'`,
        });
    }
  });
}

// Mark a pool's last drive-time compute as failed, so the UI can surface
// a retry chip. Clears when a successful recompute lands (see
// clearPoolDriveTimeFailure).
export async function markPoolDriveTimeFailure(
  poolId: string,
  failure: MatrixFailure,
): Promise<void> {
  await db
    .update(lessonLocations)
    .set({
      driveTimeFailedAt: new Date(),
      driveTimeFailedReason: `${failure.reason}: ${failure.detail.slice(0, 200)}`,
    })
    .where(eq(lessonLocations.id, poolId));
}

export async function clearPoolDriveTimeFailure(poolId: string): Promise<void> {
  await db
    .update(lessonLocations)
    .set({ driveTimeFailedAt: null, driveTimeFailedReason: null })
    .where(eq(lessonLocations.id, poolId));
}

export interface RecomputeOutcome {
  computed: boolean;
  reason?: MatrixFailure;
}

// Convenience wrapper for the coach pool-CRUD hook points. Loads the pool,
// runs computeAgainstActivePools, and either persists the google rows
// (clearing the pool's failure flag) or records the failure. Never throws
// — route handlers await the result fire-and-forget and keep serving the
// rest of their work even if Google is down. ADR 044 constraint: must NOT
// be called from inside a transaction — the inner compute hits Google.
export async function recomputePoolDriveTimes(
  poolId: string,
): Promise<RecomputeOutcome> {
  const rows = await db
    .select({
      id: lessonLocations.id,
      address: lessonLocations.address,
      city: lessonLocations.city,
      state: lessonLocations.state,
      zip: lessonLocations.zip,
      householdId: lessonLocations.householdId,
    })
    .from(lessonLocations)
    .where(eq(lessonLocations.id, poolId))
    .limit(1);
  const pool = rows[0];
  if (!pool) return { computed: false };

  const result = await computeAgainstActivePools(pool);
  if (!result.ok) {
    await markPoolDriveTimeFailure(poolId, result.failure);
    return { computed: false, reason: result.failure };
  }
  await persistSuccessfulCells(result.cells);
  await clearPoolDriveTimeFailure(poolId);
  return { computed: true };
}

// Runs the full-matrix recompute and persists every google-sourced cell.
// Used by the coach "Recalculate drive times" action and the one-time
// backfill endpoint. Returns a summary the route can pass to the UI.
export interface FullRecalculateOutcome {
  computed: boolean;
  cellCount: number;
  reason?: MatrixFailure;
}

export async function recomputeAllPoolDriveTimes(): Promise<FullRecalculateOutcome> {
  const result = await recalculateAllDriveTimes();
  if (!result.ok) {
    return { computed: false, cellCount: 0, reason: result.failure };
  }
  await persistSuccessfulCells(result.cells);
  return { computed: true, cellCount: result.cells.filter((cell) => cell.routable).length };
}

// Minimum drive time from `newPoolId` to any active SHARED pool, measured
// against the matrix cells we just computed (google buffer not applied
// here — this is the raw routing distance). Used by the parent-create
// flow to decide auto-approved vs pending (compared to availability_
// config.max_family_pool_drive_minutes). Returns null when there are no
// shared pools in the cells, which keeps the parent-create flow in
// 'pending' as a conservative default.
export function minDriveMinutesToSharedPool(
  newPoolId: string,
  cells: MatrixCell[],
  sharedPoolIds: Set<string>,
): number | null {
  let min: number | null = null;
  for (const cell of cells) {
    if (cell.fromId !== newPoolId) continue;
    if (!sharedPoolIds.has(cell.toId)) continue;
    if (!cell.routable) continue;
    if (min === null || cell.durationMinutes < min) min = cell.durationMinutes;
  }
  return min;
}

async function loadOtherActivePools(exceptId: string): Promise<PoolForCompute[]> {
  return db
    .select({
      id: lessonLocations.id,
      address: lessonLocations.address,
      city: lessonLocations.city,
      state: lessonLocations.state,
      zip: lessonLocations.zip,
      householdId: lessonLocations.householdId,
    })
    .from(lessonLocations)
    .where(
      and(
        eq(lessonLocations.isActive, true),
        ne(lessonLocations.id, exceptId),
      ),
    );
}

export async function loadSharedActivePoolIds(): Promise<Set<string>> {
  const rows = await db
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(and(eq(lessonLocations.isActive, true), isNull(lessonLocations.householdId)));
  return new Set(rows.map((row) => row.id));
}
