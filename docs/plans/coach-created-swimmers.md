# Coach-created swimmers (unlinked swimmers + family claim)

Status: draft.
Owner: Hector.
Related ADR: `docs/decisions/038-coach-created-swimmers.md` (draft).

## Why

Today every swimmer belongs to a household (ADR 017: `swimmers.household_id NOT NULL`). That assumes a parent account exists before a swimmer can be tracked. Jason routinely starts coaching kids before the family signs up: he wants to evaluate them, log meet times, and keep notes so when the family eventually creates an account, the history is already there.

The two existing workarounds, (a) forcing Jason to collect a parent email and send an invite before any work can begin, or (b) creating a stand-in household owned by Jason, both have real problems. (a) blocks real-world coaching. (b) stores a minor's data in a household Jason controls, which blurs the "coach vs. parent" boundary and makes every permission check that asks "is the caller an owner of this household?" wrong.

This plan creates a first-class **unlinked swimmer** concept: a swimmer that belongs to no household. The coach can track them normally; parents never see them until a coach-initiated link connects the swimmer to a real household.

## Scope (decided)

- Parents never browse or search Jason's unlinked swimmers. Linking is coach-initiated only.
- Two linking paths:
  - **Link to existing household.** Jason picks a known household and attaches the swimmer. The parent is notified in-app (no email in v1).
  - **Claim link.** Jason generates a single-use token for the unlinked swimmer, same lifecycle as `household_invites` (72h TTL, revocable, one-shot). A parent opens the link, signs up or logs in, and the swimmer joins their household with full history.
- An unlinked swimmer is never public. `is_public` stays false; `public_consent_at` / `public_consent_by` stay null. There is no "coach consent" that substitutes for parent consent.
- Unlinked swimmers can have: evaluations, ratings, coach notes, meet times, league registrations, personal bests, clubs.
- Unlinked swimmers **cannot** be booked and have no balance. Booking and the balance ledger are per household (ADR 029, ADR 036).
- Duplicates are resolved by a coach-only merge (section 4). Parents never merge.
- Kids under 13 who end up unlinked long-term: the plan assumes a **coach retention policy** we will spell out in section 6; subject to legal review.

Out of scope for v1: parent-initiated search, bulk create, auto-match on parent signup by name/birthdate, email notification on link.

## 1. Data model

### 1.1 The "unlinked swimmer" shape

Two realistic options. The plan picks (A); (B) is documented so the ADR can argue why we rejected it.

**Option A (chosen): make `swimmers.household_id` nullable.**

- `household_id uuid NULL REFERENCES households(id) ON DELETE RESTRICT` (was `NOT NULL`).
- Add `coach_created_by uuid NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT` populated on insert when `household_id IS NULL`. Carries the authoring coach for audit and for "created by Coach X" copy on the claim page. For swimmers that originate with a parent-created household, this column stays null.
- Add a check constraint: `household_id IS NOT NULL OR coach_created_by IS NOT NULL`. A swimmer must be either household-owned or coach-created.
- Add partial unique / pointer-safety index: `CREATE INDEX swimmers_unlinked_idx ON swimmers (coach_created_by) WHERE household_id IS NULL AND archived_at IS NULL`. Cheap listing for the Unlinked filter.
- `is_public` must stay false while `household_id IS NULL`. Extend the existing `public_consent_required` check:
  ```
  (NOT is_public)
  OR (public_consent_at IS NOT NULL
      AND public_consent_by IS NOT NULL
      AND household_id IS NOT NULL)
  ```
  so the DB rejects any attempt to mark an unlinked swimmer public.

**Option B (rejected): a coach-owned "holder" household.**

- Pros: zero changes to every query/middleware that already reads `swimmer.household_id`.
- Cons: writes real household rows Jason "owns"; breaks the ADR 017 invariant that every household has exactly one owner profile from Supabase-created signup; makes the roster leak "Jason household" strings into audit log payloads; invites the exact permission-boundary blur the feature is trying to avoid.

ADR 038 captures the rationale.

### 1.2 Claim tokens

New table `swimmer_claim_links` modeled on `household_invites`:

```
id               uuid pk default random
swimmer_id       uuid not null REFERENCES swimmers(id) ON DELETE RESTRICT
token_hash       text not null unique
created_by       uuid not null REFERENCES profiles(id) ON DELETE RESTRICT
expires_at       timestamptz not null default now() + '72 hours'
revoked_at       timestamptz
accepted_at      timestamptz
accepted_by      uuid REFERENCES profiles(id) ON DELETE RESTRICT
accepted_into    uuid REFERENCES households(id) ON DELETE RESTRICT  -- set on claim
created_at       timestamptz not null default now()
```

- Same check constraint pattern as `household_invites`: `NOT (revoked_at IS NOT NULL AND accepted_at IS NOT NULL)`.
- Partial unique index on `swimmer_id` where `revoked_at IS NULL AND accepted_at IS NULL` so only one live link per swimmer exists at a time (matches "Jason regenerates → old one invalidated").
- Raw token is returned once at generation and never stored. API only sees the hash.
- `accepted_into` is useful on audit queries ("which household claimed this?") without re-joining `household_members`.

### 1.3 Migrations (`pnpm db:generate`)

Three generated migrations to keep each change reviewable:

1. `swimmers_nullable_household`: `ALTER TABLE swimmers ALTER COLUMN household_id DROP NOT NULL`, add `coach_created_by`, add check constraint, add index, drop-and-recreate the `public_consent_required` check with the new condition.
2. `swimmer_claim_links`: create table + indexes.
3. `audit_log_swimmer_actions` (custom migration, `--custom --name=`): extends the audit-log action string list we document in the plan (no DB-level enum change — `action` is `text`). Optional; nothing requires it but it's where to add a check constraint later if we start validating action strings.

Migration 1 is incompatible with existing code paths that assume `swimmer.householdId: string` — see 1.4.

### 1.4 Code touchpoints that assume `swimmer.household_id` exists

These must all be audited. The plan calls out each one and the required behavior under the new model. Most are **safe**: they only run on swimmers that already have a household because they either filter by `req.householdId` or by `is_public = true`. Those get a type change from `string` to `string | null` and the existing WHERE clauses keep them correct. The write paths need actual logic changes.

Parent / household reads (safe, type widening only — these queries never return unlinked swimmers because they filter by `householdId = req.householdId` first):

- `apps/api/src/middleware/requireHouseholdSwimmer.ts:12` — WHERE already includes `swimmers.householdId = req.householdId`. A null-household swimmer can never match. Still: switch the comparison to `and(eq(swimmers.id, swimmerId), eq(swimmers.householdId, req.householdId), ...)` which already rejects NULL by SQL three-valued logic; no change.
- `apps/api/src/routes/households.ts:77` — counts a household's swimmers for the `/households/mine` payload. Safe.
- `apps/api/src/routes/swimmers.ts:246` — parent swimmer list, filters on household. Safe.
- `apps/api/src/routes/parentProgress.ts:363` — same.
- `apps/api/src/routes/invites.ts:137` — accept-invite flow blocks when the caller's household has swimmers. Safe (unlinked swimmers don't belong to any household, so they can never appear here).

Lesson / booking paths (safe at read time, need explicit reject at write time):

- `apps/api/src/routes/lessons.ts:696` and `:1147` — booking validates that all requested swimmers belong to the caller's household. Unlinked swimmers (`householdId = NULL`) already fail `eq(swimmers.householdId, callerHouseholdId)` — the three-valued-logic comparison yields UNKNOWN, which means the row is excluded from the result, so the "not found" path is already correct. **Add an explicit 422 for the case where a caller somehow references an unlinked swimmer by id** — defense in depth — but no functional change.
- `apps/api/src/routes/coachLessons.ts:1798` — coach booking. Same story. Jason cannot book an unlinked swimmer: the booking code needs `householdId` to charge balance and to key the lesson row. Return 422 `swimmer_unlinked` explicitly.
- `apps/api/src/routes/coachLessons.ts:2160`, `:2209` — dashboard tiles ("top families by lessons"). Unlinked swimmers have no lessons by construction; no change.

Coach reads that include household context (need defensive handling):

- `apps/api/src/routes/coachSwimmers.ts:210`, `:221`, `:229`, `:281` — the detail endpoint joins on `swimmer.householdId` to fetch household members, home pool, and household name. For an unlinked swimmer: skip the household joins entirely and return `householdId: null`, `householdName: null`, `members: []`, `homePool: null`. The `CoachSwimmerDetail` shape needs those fields to become nullable (shared schema change).
- `apps/api/src/lib/coachSwimmerList.ts:45–248` — the roster. Changes: `householdId` becomes nullable; `householdIds` filter skips nulls; the `householdName` / `memberNames` fallbacks in the final `.map()` return `null` and `[]` respectively for unlinked rows; add a `coachCreatedBy` passthrough so the roster can render the "Unlinked" badge without a second query.
- `apps/api/src/routes/coachHouseholds.ts:262–449` — "families" view aggregates swimmers by household. Unlinked swimmers simply don't appear in these groupings. No functional change; type widening only on the inner `select`.
- `apps/api/src/routes/evaluations.ts:1124, 1628, 1696` — selects `swimmers.householdId` to resolve the owning household for audit-log writes. For unlinked swimmers the audit row needs to key off something else; see 1.5.

Leaderboard (safe):

- `apps/api/src/routes/leaderboard.ts` only reads swimmers where `isPublic = true`. Unlinked swimmers cannot be public (DB check), so they never appear.

Account deletion:

- `apps/api/src/services/accountDeletion/deletion.ts:218, :721` — scans swimmers where `household_id = ?`. Unlinked swimmers are correctly excluded by this filter. See section 5 for what happens on coach account deletion (which, per ADR 034, is not a supported flow today).

Integration helper:

- `apps/api/src/__tests__/integration/helpers.ts:310` — test helper that inserts swimmers for a household. Keeps working. We add a sibling helper `insertUnlinkedSwimmer({ coachId, ... })`.

### 1.5 Audit log on an unlinked swimmer

`household_audit_log.household_id` is `NOT NULL`. We don't want to drop that. Two options:

- **(preferred)** Introduce a **coach audit log** row for unlinked-swimmer events. There is already `coach_audit_log` in the codebase (referenced by the `jsonb payload` comment in `schema.ts:317` as `migration 0048`). Reuse it. The actions we need are:
  - `coach_swimmer_created` (payload: `{ swimmerId, firstName, lastName }` — names are allowed inside coach-scoped audit; keep consistent with existing conventions)
  - `coach_swimmer_updated`
  - `coach_swimmer_archived`
  - `coach_swimmer_claim_link_created` / `_revoked`
- At link-to-existing-household time, write **two** audit rows in the same transaction:
  - A `coach_audit_log` row: `coach_swimmer_linked` with payload `{ swimmerId, householdId }`.
  - A `household_audit_log` row scoped to the target household: `swimmer_added_by_coach_link` with `targetSwimmerId`.
- At claim time (parent accepts): write **two** audit rows in the same transaction:
  - `coach_audit_log`: `coach_swimmer_claimed` with payload `{ swimmerId, householdId, acceptedBy }`.
  - `household_audit_log` scoped to the target household: `swimmer_added_via_claim`.
- At merge time (section 4): a single coach-audit row with the full payload (counts of rows moved, source swimmer id, target swimmer id, conflicts resolved).

The plan standardises the action strings in section 5.

## 2. Coach UI

### 2.1 Roster — `/coach/swimmers`

- Add primary action **"Add swimmer"** top-right. Opens a modal or routes to `/coach/swimmers/new` (route choice tracked as an open question; a dedicated page is easier to deep-link and test).
- Form fields: first name, last name, birth date, sex (required — matches today's swimmer schema). Optional: clubs, home pool note (free text, **not** a `lesson_locations` row — unlinked swimmers have no household, so no home pool can exist).
- On submit: POST `/coach/swimmers` with `{ firstName, lastName, birthDate, sex, clubs? }`. Creates a swimmer with `householdId = null`, `coachCreatedBy = req.profile.id`, `isPublic = false`. Returns the swimmer. Writes the `coach_swimmer_created` audit row.
- Roster shows a small **"Unlinked"** badge next to the swimmer name for rows where `householdId === null`. Uses design-token classes (`bg-accent-weak text-text-secondary`, not raw palette) per `CLAUDE.md`.
- Add a filter pill **"Unlinked"** alongside the existing filters. Server-side filter query `?linked=unlinked` → `loadCoachSwimmerList(isNull(swimmers.householdId))`.
- The existing roster columns "Parent" and "Home pool" render em-dashless placeholders for unlinked rows: `"—"` is a user-facing em-dash per the copy rule, use `"Not linked yet"` / `"No home pool"` instead.

### 2.2 Swimmer detail — `/coach/swimmers/[id]`

The page was just refactored into three tabs (commit a5c02e1). For an unlinked swimmer, the tabs remain but:

- **Overview tab:** the "Family" card is replaced by a **"Not linked to a family"** card with two buttons:
  - **Link to a family** — opens a search-by-household picker (reuses the `/coach/households` search endpoint). On select, confirms (one-sentence explanation of what the parent will see) and POSTs `/coach/swimmers/:id/link { householdId }`.
  - **Create claim link** — generates the single-use token, shows the full URL once, copy-to-clipboard button, explains the parent-side flow and the 72-hour expiry. Lists existing live link (if any) with revoke.
- **Merge** affordance (section 4) also sits in this card.
- Evaluations, ratings, notes, meet times work unchanged.
- Visibility toggle is **disabled** with tooltip "A family must claim this swimmer before it can be made public." (The server rejects regardless; the disabled control is a UX courtesy.)
- Member contact row is omitted (nothing to show).
- Home pool row is replaced by "No home pool on file."

### 2.3 Claim link management

On the swimmer page, if a live claim link exists, show it in a small card: masked URL, expires-at, "Revoke" button. Regenerate replaces the live link in a single transaction (revoke old, insert new).

## 3. Parent UI (claim)

The claim page lives at **`/invite/[token]`** — actually, to avoid colliding with household invites, this plan proposes a parallel route **`/claim/[token]`** so the two token namespaces stay separate and the UX copy can diverge. (Open question for Jason: or do we overload `/invite/`? See section 7.)

### 3.1 Logged-out parent

Server-render page shows:

- Page title: "Coach Jason has started tracking a swimmer for your family."
- Swimmer name, birth month-year (coarse, same as the coach meet-detail picker — never full birth date), optional "last evaluated on" date.
- A short explanation: "Once you create your account and accept, this swimmer joins your family in the app with the evaluations, notes, and meet times the coach already recorded."
- Two CTAs: **Sign up** and **Log in** (same split as the existing `/invite/[token]` flow, so we can reuse `supabase.auth.signUp` with `emailRedirectTo: /auth/confirm?returnTo=/claim/<token>`).

### 3.2 Logged-in parent

- Shows the same preview card.
- Explicit **consent step before accept**:
  - "I confirm that I am a parent or legal guardian of this swimmer." (required checkbox)
  - "Make this swimmer visible on public leaderboards." (optional — grants public consent inline; sets `is_public = true` with consent fields on the owning household at claim time; owner-only, so the same role check used by `swimmers.ts:393–400` applies here).
- **Accept** button POSTs `/claim/:token/accept`. On success, the swimmer is attached to the parent's household (which was auto-created at signup per ADR 017) and the claim link is marked accepted. The parent is routed to `/dashboard` with the swimmer card present.

### 3.3 Acceptance logic (transaction)

In `POST /claim/:token/accept`:

1. Validate the token (same steps as `invites.ts:98–115`: look up by hash, reject accepted / revoked / expired).
2. Look up the swimmer. If `household_id IS NOT NULL`, the swimmer was already claimed or linked out of band — return 409 `already_linked`.
3. Resolve the caller's household (`household_members.profileId = req.profile.id`). If none, 409 `no_household`.
4. Role check: the parent must be `owner` or `manager` of that household to accept a swimmer into it (matches the household-swimmer creation rule in `swimmers.ts:166`). The viewer case is rejected with 403.
5. CAS update on the claim link row (same pattern as `invites.ts:167–182`) so concurrent accepts resolve to exactly one success.
6. `UPDATE swimmers SET household_id = ?, coach_created_by = NULL WHERE id = ?`. Clearing `coach_created_by` keeps the "unlinked" index tight and avoids stale pointers.
7. Optional: if the parent opted into public visibility and is `owner`, set `is_public = true`, `public_consent_at = now()`, `public_consent_by = req.profile.id`. Owner-only; if the caller is `manager` we still accept the swimmer but ignore the public flag.
8. Write both audit rows (section 1.5).

## 4. Duplicates — coach-only merge

The merge rule: Jason's coach-created swimmer **moves its history into** a parent-created swimmer, and the coach-created row is deleted. The parent's profile (name, birthdate, household, consent, bookings, balance) survives untouched. Irreversible.

### 4.1 UI

On an **unlinked** swimmer's page, below "Not linked to a family," a **"Merge into a family's swimmer"** affordance. A dedicated merge page or modal shows:

1. A search picker for the destination swimmer (reuses the coach swimmer search; filtered to swimmers with `household_id IS NOT NULL`). The merge is one-way; never offered on linked swimmers.
2. A **confirmation screen** that lists exactly what will move and what will not. Pulled live from the server so the counts are correct at the moment of confirmation:
   - "Moving to [Destination First Last] (household [Name])"
   - "N evaluation sessions"
   - "N skill ratings"
   - "N coach notes"
   - "N meet times"
   - "N league registrations"
   - "N club memberships"
   - "Personal bests: faster time wins per event / course"
   - "The source profile — name, birth date, sex — will be deleted. Destination profile details (name, birth date, household, consent, balance, lessons) are not changed."
   - "This cannot be undone."
3. A typed-confirmation input: parent must type the destination swimmer's first name (not "delete" — the phrase has to be contextual so Jason doesn't blow past it). Open question: is typed confirmation sufficient, or require a second coach confirmation like the bulk-cancel flow? See section 7.
4. A big red Merge button.

### 4.2 Transactional logic

`POST /coach/swimmers/:sourceId/merge { destinationId }` runs one transaction:

Preflight (inside the transaction, under `FOR UPDATE` on both swimmer rows to serialize concurrent merges):

- Load both rows. Source must be unlinked (`household_id IS NULL`) and non-archived. Destination must be linked and non-archived. Otherwise 422 with a specific `code`.
- Load row counts for audit payload.

Moves — a single `UPDATE ... SET swimmer_id = destinationId WHERE swimmer_id = sourceId` on each:

- `evaluation_sessions`
- `skill_ratings`
- `coach_notes`
- `meet_swims` (with the PB-resolution step below)
- `league_registrations`
- `swimmer_clubs` — potential unique-index conflict on `(swimmer_id, club_id)`; we handle that by selecting source+dest club rows first and skipping any source row whose `club_id` is already on the destination (dedup); `other_club_name` free-text rows always move.
- `evaluation_drafts` — moved too, so Jason's in-progress draft keeps context.

Unique-constraint edges we have to handle up-front (not discover at UPDATE time):

- `league_registrations_swimmer_league_season_uniq (swimmer_id, league, season_start_year)`: if the destination already has a same-league same-season row, keep the destination's. Drop the source row.
- `swimmer_clubs_swimmer_club_uniq`: dedup as above.
- `drafts_coach_swimmer_screen_unique`: if a coach already has a draft on the destination for the same `screen_slug`, keep the destination's and drop the source draft.
- No unique constraint on `meet_swims`, so straight `UPDATE` works for meet times; PBs are "faster wins" by virtue of being recomputed from the full set at read time (`coachSwimmers.ts:689–724` groups by event + course and takes `MIN(time_hundredths)`). After the move, the destination's PB per event is automatically the faster of the two. The `/coach/swimmers/:id/meet-swims` route already has a duplicate-swim guard (`:778–796`) but that only runs on `POST`; merge is `UPDATE`, so that guard doesn't fire.

**Explicit public-visibility rule for moved meet times.** The merge does not change `is_public` on the destination. Moved meet times appear on public leaderboards *only if* the destination swimmer already has `is_public = true`. If the destination is private, the moved times remain private — same as any other meet time on that swimmer.

**Rating supersede / void chains.** `skill_ratings` has supersede chains (`supersedes_rating_id`, `superseded_by_rating_id`) and void pointers. `swimmer_id` is updated on every row; the chain pointers already reference `skill_ratings.id`, not `swimmer_id`, so they stay valid. Confirm via a dry-run migration in a test DB.

Delete the source:

- `DELETE FROM swimmer_claim_links WHERE swimmer_id = sourceId` (defensive — the source should not have an active link, but if a stray one exists, remove it).
- `DELETE FROM swimmers WHERE id = sourceId`.

Audit:

- Write **one** `coach_audit_log` row: `coach_swimmer_merged` with payload `{ sourceId, destinationId, counts: { sessions, ratings, notes, meets, leagues, clubs }, conflicts: { skippedClubs, skippedLeagueRegs, skippedDrafts } }`.
- Write **one** `household_audit_log` row for the destination household: `swimmer_merged_in_by_coach` with `targetSwimmerId = destinationId`.
- Both inside the same transaction as the moves (per `CLAUDE.md` audit-log rule).

Return: `204` on success. On conflict (destination already has ratings from the same session id, or any other unique violation we missed) the whole transaction rolls back and the API returns a specific error.

### 4.3 Edge cases

- Source already archived: 422 `source_archived`. Archived swimmers should not merge — Jason should unarchive first or discard.
- Destination archived: 422 `destination_archived`.
- Destination has a pending claim link somehow: impossible by construction (a claim link exists only for unlinked swimmers), but defensively 422.
- Two coaches racing to merge the same source: the `FOR UPDATE` on the source row serialises them; the second one loses with 422 `source_not_unlinked` because the first's transaction already deleted the source.
- Source has in-flight booked lessons: impossible by construction (unlinked swimmers cannot be booked). The code path still asserts zero `lesson_swimmers` rows on the source and 500s if the invariant is violated.

## 5. Audit rows and lifecycle

Standardised action strings and where they live.

| Event                                    | Table                | Action string                     | Scope              |
| ---------------------------------------- | -------------------- | --------------------------------- | ------------------ |
| Coach creates an unlinked swimmer        | `coach_audit_log`    | `coach_swimmer_created`           | coach-scoped       |
| Coach updates an unlinked swimmer        | `coach_audit_log`    | `coach_swimmer_updated`           | coach-scoped       |
| Coach archives an unlinked swimmer       | `coach_audit_log`    | `coach_swimmer_archived`          | coach-scoped       |
| Coach deletes an unlinked swimmer        | `coach_audit_log`    | `coach_swimmer_deleted`           | coach-scoped       |
| Coach creates a claim link               | `coach_audit_log`    | `coach_swimmer_claim_link_created`| coach-scoped       |
| Coach revokes a claim link               | `coach_audit_log`    | `coach_swimmer_claim_link_revoked`| coach-scoped       |
| Coach links to an existing household     | `coach_audit_log` + `household_audit_log` | `coach_swimmer_linked` / `swimmer_added_by_coach_link` | coach + household |
| Parent accepts a claim link              | `coach_audit_log` + `household_audit_log` | `coach_swimmer_claimed` / `swimmer_added_via_claim`    | coach + household |
| Coach merges an unlinked into a linked   | `coach_audit_log` + `household_audit_log` | `coach_swimmer_merged` / `swimmer_merged_in_by_coach`  | coach + household |

All writes are inside the same transaction as the data mutation (per `CLAUDE.md`).

### 5.1 Account deletion

- **Parent account deletion.** The `hardDeleteHouseholdSwimmerData` path (`deletion.ts:714`) runs on the household's swimmers only; unlinked swimmers are untouched. If the deleting parent had a swimmer that was claim-linked in before deletion, that swimmer is treated normally by the current deletion flow — it's a household swimmer at that point.
- **Coach account deletion.** Not supported today (ADR 034 covers parent deletion only). This plan does **not** add coach deletion, but it does say what *would* happen: all unlinked swimmers owned by that coach, plus their evaluations / notes / meet times, would need a destination — either reassigned to another coach, hard-deleted, or blocked ("you can't delete your account while N unlinked swimmers point to you"). Deferred; tracked as an open question.

### 5.2 Jason deletes an unlinked swimmer

- Soft-delete: sets `archived_at = now()`. Same semantics as household swimmers — the row and history stay for audit, but the swimmer disappears from active views.
- Hard-delete: not exposed in v1. If needed later, same path as `hardDeleteHouseholdSwimmerData` scoped to one swimmer id.
- Writes `coach_swimmer_archived` with payload including the counts of attached rows at the moment of archive.

### 5.3 Jason unlinks a swimmer

Open question — see section 7. Default: **no unlink.** Once linked, the swimmer is a household swimmer, and separating them again requires the same care as merge (whose history, who the data belongs to). We punt and ask Jason.

## 6. Privacy and legal

- **The point to make.** The app will hold a minor's data — full name, birthdate, evaluations, meet times, notes — without any parent account existing. This is substantively different from the current posture (a parent signed up, attested age, and chose to create the swimmer).
- **What we rely on today.** The existing coach-visible fields (`swimmer.firstName`, `lastName`, `birthDate`, `sex`) are already stored for every swimmer in the app (ADR 016). What's new is that there is no parent account that consented to the storage.
- **Legal review items.** The plan flags these for review before shipping:
  1. Is written, out-of-band coach-collected guardian consent (paper or email) sufficient to store a minor's data in the app, before the parent creates an account? If yes, do we need a scanned/attested artifact tied to each unlinked swimmer?
  2. Retention: how long can an unlinked swimmer sit unlinked before it must be archived or deleted?
  3. Does COPPA apply here (US, under 13)? Unlinked swimmers under 13 raise a specifically different bar.
  4. Right to access / delete requests from a parent for an unlinked swimmer they believe is their kid: what's the verification process?
- **Mitigations the plan proposes regardless:**
  - Unlinked swimmers never appear on public leaderboards (DB check enforces `is_public = false`).
  - Full names / birth dates / notes never log (existing rule, still applies).
  - Claim-link copy explicitly tells the parent "Coach Jason has recorded the following information about [first name]" — informed before accept.
  - `coach_audit_log.payload` may contain names (coach-scoped, consistent with current convention). It never goes to parent-visible surfaces.
  - **Retention default (pending legal):** auto-archive an unlinked swimmer after 180 days of no `evaluation_sessions.created_at` / `meet_swims.created_at` / `coach_notes.created_at` activity. Covered as a nightly cron job inside `/internal/cron/tick`. Subject to section 7 question.

Privacy review subagent must look at the final API before merge.

## 7. Phases + open questions

### Phases

**Phase 1 — Data model.** Migrations (1.3), schema widening in `packages/shared`, types updated, no UI or routes changed. Lands behind a dead-flag.

**Phase 2 — Coach can create unlinked swimmers + link to an existing household.**
- `POST /coach/swimmers` (create, unlinked)
- `POST /coach/swimmers/:id/link` (link to existing household)
- Roster "Add swimmer" + Unlinked badge + filter.
- Swimmer detail: "Link to a family" button with household picker.
- Evaluations, notes, meet times continue to work for unlinked swimmers (null-safe reads done in Phase 1).

**Phase 3 — Claim links.**
- `POST /coach/swimmers/:id/claim-link` (generate)
- `DELETE /coach/swimmers/:id/claim-link/:id` (revoke)
- `GET /claim/:token` (parent preview)
- `POST /claim/:token/accept` (parent accepts)
- `/claim/[token]` web route.

**Phase 4 — Merge.**
- `POST /coach/swimmers/:sourceId/merge`
- Merge UI with typed confirmation and live counts.
- Audit + conflict tests (integration).

**Phase 5 — Retention + legal cleanup.** Unlinked-swimmer auto-archive cron. Depends on legal answer from section 6.

Every phase ships with:
- Zod schema in `packages/shared/src/schemas/coachSwimmers.ts`.
- Integration tests on the real test DB (`pnpm test:integration`).
- `privacy-reviewer` subagent run before the PR.
- Design-token classes only; no em-dashes in user copy; mobile-first Tailwind.

### Open questions (for Jason)

1. **Route namespace.** Separate `/claim/[token]` route, or overload existing `/invite/[token]` with a `kind` discriminator in the DB? The plan prefers a separate route; cheaper to reason about.
2. **Merge confirmation.** Typed first-name confirmation vs. a second-step re-confirm (like `/coach/bulk-cancel`)? Plan prefers typed input; faster for daily coach use.
3. **Unlink.** Should Jason be able to unlink a linked swimmer back into an unlinked state (if a claim was accepted by the wrong parent, or the household disbands)? Plan default: no unlink. If yes, it's symmetric to merge (needs an owning-coach assignment).
4. **Parent notification on link-to-existing.** When Jason links an unlinked swimmer to an existing household, do we send the parent an in-app notification (coach-alerts channel currently targets the coach, not parents — ADR 031). Plan default: no notification in v1; the swimmer just appears on their dashboard. Flag for product input.
5. **Public-consent prompt at claim time.** Plan includes an optional "Make this swimmer public" checkbox on the claim page. Confirm the wording and the fallback when the accepting parent isn't the household owner (plan silently ignores the box; alternative: route them to "ask the owner").
6. **Retention window.** Default 180 days of no activity → auto-archive. Legal-review dependent.
7. **Coach deletion.** Out of scope for this plan. When we do add it, what's the unlinked-swimmer rule — block, reassign, or hard-delete?
8. **Birth date precision in the parent preview.** The plan shows `YYYY-MM` (month and year). Confirm this is enough context for the parent to recognise the swimmer without being a privacy issue if the link leaks.

### Decisions I will make without asking (unless you disagree)

- Option A (nullable `household_id`) over Option B (coach-owned holder household).
- Separate `swimmer_claim_links` table, modeled on `household_invites`, same 72-hour TTL and single-use CAS.
- Coach-scoped audit uses the existing `coach_audit_log` table; household-scoped audit continues to use `household_audit_log`; writes are paired in one transaction with the mutation.
- Unlinked swimmers can hold evaluations / ratings / notes / meet times / league regs / clubs. They cannot be booked, cannot be made public, and never surface to parents.
- Merge is irreversible, coach-only, one direction (unlinked → linked). Personal bests resolve by "faster wins" purely as a side-effect of the per-event `MIN()` aggregate; no explicit duplicate-time check.
- Parent consent flow on the claim page requires an explicit "I am a parent or legal guardian" checkbox before accept.
