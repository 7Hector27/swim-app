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

3. **Linking is coach-initiated only.** Two paths, both with no coach approval step on the other side:
   - **Direct link.** Jason picks an existing household from the coach search and attaches the swimmer. One transaction. Two audit rows (coach + household). The household's owner and all managers receive an email (`coach_linked_swimmer`) via the existing `lesson_email_outbox`, inserted in the same transaction. Viewers do not.
   - **Claim link.** A new `swimmer_claim_links` table mirrors `household_invites` (SHA-256 token hash, 72-hour TTL, single-use CAS, revocable). The coach generates the link at `/claim/[token]` (separate namespace from `/invite/[token]`); a parent opens it, signs up or logs in, and accepts. On accept, the swimmer is attached to the accepting parent's household (if they are owner or manager; viewers are rejected) and the full history comes with it. The public-visibility checkbox is owner-only; managers see "The household owner can turn this on later."

4. **Merge replaces duplicate.** When a parent-created swimmer is a duplicate of a coach-created one, a **coach-only merge** moves the coach's history (evaluations, ratings, notes, meet times, league regs, clubs, drafts) onto the parent's swimmer in one transaction, then deletes the source. The parent's profile fields, household, consent, balance, and bookings survive unchanged. Unique-constraint conflicts (same club, same league-season registration, same draft screen) resolve in favor of the destination. Personal bests resolve by the existing `MIN(time_hundredths)` aggregation at read time — no explicit duplicate check needed. Public visibility is not changed: moved meet times appear publicly only if the destination's `is_public` is already true. Merge is irreversible. The UI shows a side-by-side review (both swimmers' name / birth date / sex / clubs / leagues, plus destination household + parents, plus what-moves and what-skips counts) before a typed-destination-first-name confirmation. One audit row per log: `coach_swimmer_merged` (counts + conflicts, no names) and `swimmer_merged_in_by_coach` on the destination household.

5. **Hard-delete of unlinked swimmers.** Jason can permanently delete an unlinked swimmer (not just archive). Linked swimmers keep today's rules (archive only; hard-deletion only through account deletion, ADR 034). One transaction removes the swimmer plus its evaluations, ratings, notes, meet times, leagues, clubs, drafts, and claim links. **Historical `coach_audit_log` rows scoped to this swimmer are also deleted inside the same transaction** — they carry `target_swimmer_id` (`ON DELETE RESTRICT`, which would block the swimmer DELETE) **and** their payloads include the swimmer's name, so keeping them would re-expose data the deletion is meant to remove. The terminal `coach_swimmer_hard_deleted` row written at the end of the transaction is the only coach-audit trace that survives; it omits `target_swimmer_id` and carries **ids and counts only** in its payload. UX is a typed-first-name confirmation modal with full counts.

6. **Append-only trigger exception.** The merge and hard-delete handlers each run `SET LOCAL swim_app.allow_coach_swimmer_rewrite = 'on'` as the first statement in their transaction. The existing append-only triggers on `skill_ratings` (migrations 0020, 0062, 0092) and `evaluation_sessions` (migration 0062) are modified in migration 0098 to permit `swimmer_id` transitions when the setting is `'on'`, and to leave every other locked column locked. The "only apply when source is coach-created" rule is enforced at both layers: the trigger looks up `OLD.swimmer_id`'s `household_id` and rejects the rewrite unless the source is unlinked (`household_id IS NULL`), and the API handler preflight-checks the same condition. The DB-level check is the backstop; the handler check is the typed-error UX. `CLAUDE.md` lists merge and hard-delete as the only permitted callers; any future caller must appear in that list with its own ADR. Other append-only tables (`household_balance_ledger`, `user_policy_acceptances`) are not touched by these paths.

7. **Audit.** Coach-scoped events (`coach_swimmer_created`, `_updated`, `_archived`, `_hard_deleted`, `_claim_link_created`, `_claim_link_revoked`, `_merged`) write to `coach_audit_log`. Link and claim events write pair rows to both `coach_audit_log` and `household_audit_log` inside the same transaction as the mutation. Payloads for destructive events (`_hard_deleted`, `_merged`) carry ids and counts only — no names. On hard delete the earlier swimmer-scoped rows are wiped inside the same transaction (see point 5); on merge the source swimmer's rows re-point to the destination via the append-only bypass (point 6) rather than being deleted.

8. **No unlink in v1.** Once linked by either path, a swimmer is a household swimmer. Recovery from a mislink is parent-side archive plus coach re-create. Revisit post-launch.

9. **Coach account deletion is blocked while unlinked swimmers exist.** Coach deletion is not supported today (ADR 034 covers parent deletion only); when it is built, the rule is set now: it must be blocked while any `swimmers.coach_created_by` row points to the deleting coach. Jason links, claims, or hard-deletes each one first.

10. **Legal review gates shipping.** Storing a minor's data without any parent account consent is a new posture. Before Phase 2 ships, a legal review must confirm that out-of-band coach-collected guardian consent suffices and establish a retention policy for unlinked swimmers (default: auto-archive after 180 days of no activity; subject to review).

The full implementation plan lives in `docs/plans/coach-created-swimmers.md`.

## Consequences

- `swimmer.householdId` is now `string | null` throughout `packages/shared` and every API route. Read sites that already filter by `householdId = req.householdId` are safe under three-valued logic; coach-list endpoints need explicit null handling for household-member joins and home-pool joins.
- Coach booking (`POST /coach/lessons`, parent batch) and all public-leaderboard paths return a clear 422 / empty-result when an unlinked swimmer is referenced. Booking requires a household (ADR 029, ADR 036).
- `swimmer_claim_links` is a sibling of `household_invites`; the two are not interchangeable but their semantics match (single-use, TTL-bound, revocable).
- Parent UX gains a new `/claim/[token]` route (separate from `/invite/[token]`). Signup from a claim link routes `emailRedirectTo` to `/auth/confirm?returnTo=/claim/<token>` the same way the household-invite flow does.
- Parents never see or search unlinked swimmers; the swimmer-visible dashboard remains household-scoped only.
- Merge and hard-delete are new coach surface area: audited, single-transaction, irreversible, gated by typed-first-name confirmation, and run under `SET LOCAL swim_app.allow_coach_swimmer_rewrite = 'on'`.
- `CLAUDE.md`'s append-only rule gains an explicit exception list naming merge and hard-delete. Any future caller must appear in that list with an ADR reference.
- Direct link emits an email to the household's owner + managers through the existing outbox. A new outbox event type (`coach_linked_swimmer`) is introduced; first-name-only payload, same transaction as the link.
- Coach account deletion (not supported today per ADR 034) now has a locked rule: blocked while any unlinked swimmer points to that coach.
- The plan does not change public leaderboard rules (ADR 023), the balance ledger (ADR 036), the account-deletion engine (ADR 034), or the audit-log transactional rule from `CLAUDE.md`.
