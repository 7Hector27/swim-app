import { and, eq, ne } from "drizzle-orm";
import type { PoolApprovalStatus } from "@swim-app/shared";

import type { db } from "../db/client";
import { lessonLocations } from "../db/schema";

type HomePoolTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Nobody, family or coach, can book a home pool or move a lesson into it until
// the coach approves it (ADR 044). Shared pools are always approved.
export function isUnapprovedHomePool(pool: {
  householdId: string | null;
  approvalStatus: PoolApprovalStatus;
}): boolean {
  return pool.householdId !== null && pool.approvalStatus !== "approved";
}

// A pool the coach hasn't approved can't be booked, so it never replaces an
// approved default. It can become the default once it's approved.
export async function canBecomeDefault(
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
