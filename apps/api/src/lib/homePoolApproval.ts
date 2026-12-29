import type { PoolApprovalStatus } from "@swim-app/shared";

// Nobody, family or coach, can book a home pool or move a lesson into it until
// the coach approves it (ADR 044). Shared pools are always approved.
export function isUnapprovedHomePool(pool: {
  householdId: string | null;
  approvalStatus: PoolApprovalStatus;
}): boolean {
  return pool.householdId !== null && pool.approvalStatus !== "approved";
}
