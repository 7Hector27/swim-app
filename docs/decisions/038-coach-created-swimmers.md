# 038 — Coach-created (unlinked) swimmers and family claim

**Date:** 2026-12-16
**Status:** Draft

## Context

ADR 017 made every swimmer belong to exactly one household (`swimmers.household_id NOT NULL`). That assumes a parent account exists before any swimmer data is recorded. In practice Jason starts coaching kids before the family has signed up: he evaluates them, logs meet times, and keeps notes on paper. Today there is no way to put those kids into the app without creating a stand-in household that Jason owns, which:

- violates the "one household owner per real family" posture that drives every permission check,
- stores a minor's data under a profile Jason controls, blurring the coach-vs-parent boundary, and
- requires manually migrating the swimmer out of Jason's holder household once the real family signs up.

We want to let Jason track a swimmer without a household, and connect that swimmer to a real household later. Parents must never be able to browse Jason's pre-household swimmers or see each other's; linking must be coach-initiated.

## Decision

We introduce a first-class **unlinked swimmer** concept.

1. **Nullable `household_id` on `swimmers`.** `household_id` becomes nullable; a new `coach_created_by` column (nullable, FK to `profiles`) records the authoring coach. A check constraint enforces `household_id IS NOT NULL OR coach_created_by IS NOT NULL`. The `public_consent_required` check is extended to also require `household_id IS NOT NULL` whenever `is_public = true`, so the DB rejects any attempt to make an unlinked swimmer public. An unlinked swimmer is never public, never appears on leaderboards, and is never returned to parents by any route.

2. **Rejected: coach-owned holder household.** The alternative (model unlinked swimmers as members of a hidden "Jason" household) was rejected. It would preserve existing query shapes but would also let a coach appear in `household_members`, which is precisely the boundary the household model exists to enforce. Writing bogus household rows for coach workflow would corrupt audit payloads, the leaderboard eligibility rules, and the household-owner uniqueness constraint. The query-widening cost (make `swimmer.householdId` nullable throughout the Node code paths) is a one-time migration we can do cleanly; the boundary cost of the alternative would compound forever.

3. **Linking is coach-initiated only.** Two paths:
   - **Direct link.** Jason picks an existing household from the coach search and attaches the swimmer. One transaction, two audit rows (coach + household).
   - **Claim link.** A new `swimmer_claim_links` table mirrors `household_invites` (SHA-256 token hash, 72-hour TTL, single-use CAS, revocable). The coach generates the link; a parent opens it, signs up or logs in, and accepts. On accept, the swimmer is attached to the accepting parent's household (if they are owner or manager of it) and the full history comes with it.

4. **Merge replaces duplicate.** When a parent-created swimmer is a duplicate of a coach-created one, a **coach-only merge** moves the coach's history (evaluations, ratings, notes, meet times, league regs, clubs, drafts) onto the parent's swimmer in one transaction, then deletes the source. The parent's profile fields, household, consent, balance, and bookings survive unchanged. Unique-constraint conflicts (same club, same league-season registration, same draft screen) resolve in favor of the destination. Personal bests resolve by the existing `MIN(time_hundredths)` aggregation at read time — no explicit duplicate check needed. Public visibility is not changed: moved meet times appear publicly only if the destination's `is_public` is already true. Merge is irreversible and audited with a single `coach_swimmer_merged` row carrying the row-count payload.

5. **Audit.** Coach-scoped events (`coach_swimmer_created`, `_updated`, `_archived`, `_claim_link_created`, `_claim_link_revoked`, `_merged`) write to `coach_audit_log`. Link and claim events write pair rows to both `coach_audit_log` and `household_audit_log` inside the same transaction as the mutation.

6. **Legal review gates shipping.** Storing a minor's data without any parent account consent is a new posture. Before Phase 2 ships, a legal review must confirm that out-of-band coach-collected guardian consent suffices and establish a retention policy for unlinked swimmers (default: auto-archive after 180 days of no activity; subject to review).

The full implementation plan lives in `docs/plans/coach-created-swimmers.md`.

## Consequences

- `swimmer.householdId` is now `string | null` throughout `packages/shared` and every API route. Read sites that already filter by `householdId = req.householdId` are safe under three-valued logic; coach-list endpoints need explicit null handling for household-member joins and home-pool joins.
- Coach booking (`POST /coach/lessons`, parent batch) and all public-leaderboard paths return a clear 422 / empty-result when an unlinked swimmer is referenced. Booking requires a household (ADR 029, ADR 036).
- `swimmer_claim_links` is a sibling of `household_invites`; the two are not interchangeable but their semantics match (single-use, TTL-bound, revocable).
- Parent UX gains a new `/claim/[token]` route. Signup from a claim link routes `emailRedirectTo` to `/auth/confirm?returnTo=/claim/<token>` the same way the household-invite flow does.
- Parents never see or search unlinked swimmers; the swimmer-visible dashboard remains household-scoped only.
- Merge is new coach surface area: audited, single-transaction, irreversible, and gated by typed confirmation.
- Coach account deletion (not supported today per ADR 034) acquires a new question: what happens to that coach's unlinked swimmers. Deferred.
- The plan does not change public leaderboard rules (ADR 023), the balance ledger (ADR 036), or the audit-log transactional rule from `CLAUDE.md`.
