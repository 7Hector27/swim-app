// ADR 044. Payload shape for the family-facing email Jason sends when he
// approves, rejects, or removes a parent-added home pool. Same
// household-scoped outbox event shape as balance_adjusted.
//
// 'removed' is docs/plans/pool-delete.md: the coach deleted the pool
// from /coach/families/[id]. The family doesn't see a removal reason
// today, so the 'removed' body is short and name-only.

export interface ParentHomePoolDecidedEmailPayload {
  kind: "parent_home_pool_decided";
  decision: "approved" | "rejected" | "removed";
  poolName: string;
  // Reason required for 'rejected', optional for 'approved', always
  // null for 'removed'. Shown in the body of the email verbatim.
  reason: string | null;
  deepLink: string;
  coachFirstName: string | null;
}
