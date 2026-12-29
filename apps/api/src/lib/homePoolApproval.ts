import type { PoolApprovalStatus } from "@swim-app/shared";

// Families can't book a home pool until the coach approves it (ADR 044).
// Shared pools are always approved. Coach bookings don't use this check.
export function isUnapprovedHomePool(pool: {
  householdId: string | null;
  approvalStatus: PoolApprovalStatus;
}): boolean {
  return pool.householdId !== null && pool.approvalStatus !== "approved";
}
