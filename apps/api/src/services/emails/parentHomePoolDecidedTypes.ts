// ADR 044. Payload shape for the family-facing email Jason sends when he
// approves or rejects a parent-added home pool. Same household-scoped
// outbox event shape as balance_adjusted.

export interface ParentHomePoolDecidedEmailPayload {
  kind: "parent_home_pool_decided";
  decision: "approved" | "rejected";
  poolName: string;
  // Reason required for 'rejected', optional for 'approved'. Shown in the
  // body of the email verbatim.
  reason: string | null;
  deepLink: string;
  coachFirstName: string | null;
}
