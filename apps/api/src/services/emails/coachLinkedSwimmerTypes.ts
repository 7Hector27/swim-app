// Payload for the `coach_linked_swimmer` outbox event — ADR 038 Phase 2.
// Fires when Jason links a coach-created (unlinked) swimmer into an
// existing household. Household-scoped like balance_* events; scope
// columns (lesson_id, batch_id, bulk_cancellation_id) stay NULL and
// household_id carries the identity.
//
// Content rule (ADR 038 §5.0): first names only across the email
// transport. No last names, no birth dates, no ids.

export interface CoachLinkedSwimmerEmailPayload {
  kind: "coach_linked_swimmer";
  // Swimmer's first name, snapshotted at enqueue time so a later rename
  // never retroactively repaints a scheduled email.
  swimmerFirstName: string;
  // Coach's first name, same snapshot discipline. Null falls back to
  // "Your coach" in the renderer.
  coachFirstName: string | null;
  // Household name, used in the subject + preview text. Snapshotted.
  householdName: string;
  // Absolute deep link to /dashboard so the parent can jump straight
  // to the swimmer. Built from env.siteUrl at enqueue time.
  deepLink: string;
}
