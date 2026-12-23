// Resolve "drive time from Jason's default shared pool" for an arbitrary
// set of home-pool ids. Extracted so GET /coach/home-pools/pending and
// GET /coach/households/:id/home-pools share one implementation: picks
// the default shared pool via the resolver (one-off + yearly closures
// applied to today LA), then looks up the drive-time matrix rows from
// each input pool to that default. Drive time is reported as null for a
// pool when the matrix row is missing, when the pool's
// `driveTimeFailedAt` is set, or when no shared pool survives today's
// closures. Callers render "Drive time unavailable" in all three cases.

import { and, eq, inArray, isNull } from "drizzle-orm";

import { resolveDefaultPool, todayLA } from "@swim-app/shared";

import { db } from "../../db/client";
import {
  lessonLocations,
  poolClosures,
  poolClosuresYearly,
  poolDriveTimes,
} from "../../db/schema";

export interface DriveTimeFromDefault {
  driveMinutes: number | null;
  defaultSharedPoolName: string | null;
}

export interface DriveTimeInputPool {
  poolId: string;
  driveTimeFailedAt: Date | null;
}

export async function resolveDriveTimesFromDefaultPool(
  pools: DriveTimeInputPool[],
): Promise<Map<string, DriveTimeFromDefault>> {
  const result = new Map<string, DriveTimeFromDefault>();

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

  const [oneOffClosureRows, yearlyClosureRows] = await Promise.all([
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

  const driveMinutesByPool = new Map<string, number>();
  if (defaultSharedPool !== null && pools.length > 0) {
    const poolIds = pools.map((pool) => pool.poolId);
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

  for (const pool of pools) {
    const minutes = driveMinutesByPool.get(pool.poolId);
    const driveTimeAvailable =
      defaultSharedPool !== null &&
      pool.driveTimeFailedAt === null &&
      minutes !== undefined;
    result.set(pool.poolId, {
      driveMinutes: driveTimeAvailable ? minutes! : null,
      defaultSharedPoolName: driveTimeAvailable ? defaultSharedPool!.name : null,
    });
  }

  return result;
}
