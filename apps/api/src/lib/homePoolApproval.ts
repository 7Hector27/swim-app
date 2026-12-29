import type { PoolApprovalStatus } from "@swim-app/shared";

// Families can't book a home pool until the coach approves it, and nobody can
// move a lesson into one (ADR 044). Shared pools are always approved. New
// bookings made by the coach don't use this check.
export function isUnapprovedHomePool(pool: {
  householdId: string | null;
  approvalStatus: PoolApprovalStatus;
}): boolean {
  return pool.householdId !== null && pool.approvalStatus !== "approved";
}
