# Accounts, roles, and permissions

## Roles

| Role         | Who                              | How they get it                                        |
| ------------ | -------------------------------- | ------------------------------------------------------ |
| coach        | Jason                            | Normal signup, then one SQL update. No UI can grant it |
| parent       | Parents and adult swimmers (18+) | Public signup after the age check (default role)       |
| teen (later) | Swimmers 13 to 17                | Parent invite only                                     |

No role: public visitors, and kids under 13 (no accounts ever).

## Rules

- The role never comes from signup data. The database sets every new profile to parent.
- Users can change only their own name and phone.
- The API blocks accounts with no `age_attested_at` (`403 Forbidden`) or with `disabled_at` set (`401 Unauthorized`). Disabled profiles return 401 because they represent a deleted account — the identity no longer exists, so the client must clear its session rather than retry with the same token. The auth user is hard-deleted in a post-commit task after deletion (ADR 034), so stale access tokens may still verify at Supabase during that window; the `disabled_at` check is the authoritative "this account is gone" signal until Supabase catches up.
- **`requireUser` check order** (see `apps/api/src/middleware/requireUser.ts`): (1) `Authorization: Bearer <token>` header present → else `401 Unauthorized`; (2) token verified against Supabase via `getUser` → network failure returns `503 Auth service unavailable`, invalid/revoked token returns `401 Unauthorized`; (3) the Supabase user carries an `email` → else `401 Unauthorized`; (4) `auth.users.email_confirmed_at` is non-null → else `403 Forbidden` with body `{ error: "email_not_confirmed" }` (logged with `reason: email_not_confirmed`). The web client routes this specific body to `/auth/confirm-pending` so the user can resend the confirmation email. This gate exists to close the pre-hijacking window — Supabase creates the profile + household + policy acceptances via trigger the moment the auth user is inserted, so an attacker who signed up with a victim's email must not be able to take any action on those tables before the real owner clicks the link; (5) a `profiles` row exists for `auth.users.id` → else `403 Forbidden` (logged with `reason: no_profile`); (6) `profiles.disabled_at` is `NULL` → else `401 Unauthorized` (logged with `reason: disabled`, see ADR 034); (7) `profiles.age_attested_at` is set → else `403 Forbidden` (logged with `reason: age_not_attested`). Email-confirmation is intentionally checked before the profile / disabled / age-attested gates because an unconfirmed session is the pre-hijacking surface; if the dashboard's "Confirm email" toggle is on (which it must be per `docs/launch-checklist.md`) a legitimate deletion-in-flight still reaches step 6 because deletion requires a prior signed-in (and therefore confirmed) session. Disabled stays checked before age-attestation for the same reason as before: a deleted account that happens to have missed age attestation must still surface as `401`, not `403`, so the client clears its session rather than retrying.
- Birth dates from signup are checked, then discarded.
- The API enforces every permission. Every table has RLS on with no policies, which denies all access on purpose: the browser's public key can't read anything, and the API connects as the database owner.
- The app role is read from the database on every request, never from the JWT.
- Tokens are verified against Supabase's auth server on every request via `getUser`, not decoded locally. Revoked sessions and banned users are rejected immediately rather than being allowed until the JWT's `exp` claim expires. The verification happens in the Express API's `requireUser` middleware — the single source of truth for session liveness. Next.js route handlers under `apps/web/src/app/api/` are **thin proxies**: they use `supabase.auth.getSession()` only to extract the access token from the SSR cookie and forward it as a Bearer header to the API, which re-verifies via `getUser`. Proxies never make authorization decisions themselves.
- **Every signup path must pass `emailRedirectTo`** when calling Supabase's signup API. The confirmation email template (`supabase/templates/confirmation.html`) builds the confirmation link as `{{ .RedirectTo }}&token_hash=…` with no fallback — if `emailRedirectTo` is omitted, `.RedirectTo` is empty and the link is broken. Normal signup sets it to `/auth/confirm?`; invite signup sets it to `/auth/confirm?returnTo=<encoded>`.

## Households

Every parent profile belongs to exactly one household. Signup automatically creates a household named `"[last word of fullName] household"` and adds the new profile as its `owner`.

### Household roles

| Role    | Who                                 | Permissions                                                       |
| ------- | ----------------------------------- | ----------------------------------------------------------------- |
| owner   | The profile that created the account | Full control: manage swimmers, set `is_public` to `true` or `false`, manage household membership |
| manager | Additional trusted adults            | Manage swimmers, set `is_public` to `false`; cannot set `is_public` to `true` |
| viewer  | Read-only household members          | View swimmers and set `is_public` to `false`; cannot set `is_public` to `true` or edit swimmer data |

### Member management rules

- **Rename** (`PATCH /households/mine`): owner only. Name 1–50 characters.
- **Change role** (`PATCH /households/mine/members/:profileId`): owner only. Target role must be `manager` or `viewer`; `owner` is set only via transfer. Owner cannot change their own role this way.
- **Remove member** (`DELETE /households/mine/members/:profileId`): owner only. Cannot remove themselves. The removed member is atomically placed in a new solo household (named from their last name) as its owner.
- **Leave** (`DELETE /households/mine/members/me`): any non-owner member. Owner must transfer ownership first (409 `must_transfer_first`). The leaver is atomically placed in a new solo household as its owner.
- **Transfer ownership** (`POST /households/mine/transfer-ownership`): owner only. Target must be an existing member. The transaction demotes the current owner to manager before promoting the target, so the `UNIQUE (householdId) WHERE role='owner'` constraint is never violated. Cannot transfer to self.
- **Account deletion by the owner when only viewers remain** (ADR 034, `POST /me/deletion/confirm`): the "must transfer first" guard applies only when another `owner` or `manager` is present. If the only other members are viewers, the owner is allowed to self-delete and the engine runs the **solo teardown path** — the household, its swimmers, and all household-scoped data are torn down, and the remaining viewer rows go with the `household_members` wipe. The viewers' own profiles are untouched; they are released from the deleted household and can be re-invited elsewhere. This is deliberate: viewers can't manage swimmers, so leaving an ownerless household behind serves nobody. Deleting a member who is a non-owner while any owner/manager still remains always runs the `leave` path (member row + audit-log payloads scrubbed, profile scrubbed, household untouched).

### Self-serve account deletion

Full design in ADR 034 and `docs/plans/account-deletion.md`. Summary of the user-visible contract:

- **`POST /me/deletion/preview`** (parent-only, under `requireUser`): returns counts and the predicted scope — `householdName`, `memberCount`, `swimmers[]`, `pastLessonCount`, `futureLessonCount`, `ownerMustTransferFirst`, and `callerRole` (`"owner" | "manager" | "viewer" | null`). The Phase 4 UI pre-fetches this at `/account` server render so the Delete-account section can render per-case copy with no client round-trip. Four render branches: **solo-alone** (only member), **solo-owner-with-viewers**, **leave** (non-owner with others present), **blocked-owner-must-transfer** (no delete button; link to `/household` for transfer).
- **`POST /me/deletion/confirm`**: body is `{ password, confirmationPhrase }`. Rate-limited to 5 attempts per hour per profile (`middleware/accountDeletionRateLimit.ts`). Status codes:
  - **`204 No Content`** on success. The web client signs the user out and lands them on the public `/account/deleted` page. The transaction has committed before the response; external cleanup (Google Calendar reconcile + Supabase Auth hard-delete) runs post-commit with retry state in `account_deletion_jobs`.
  - **`422 confirmation_phrase_mismatch`** — phrase didn't match. See the phrase rule below.
  - **`403 invalid_password`** (intentionally *not* 401) — password check failed. Distinct from the global 401 convention (every web Server Action redirects to `/api/signout` on a 401) so a mistyped confirmation password doesn't sign the user out of the rest of their account.
  - **`409 must_transfer_first`** — owner with another owner/manager present; UI prompts transfer.
  - **`409 already_deleted`** — profile already scrubbed (race with a prior confirm).
  - **`429`** — rate-limited; `Retry-After` header carries the suggestion in seconds.
  - **`500 account_deletion_id_mismatch`** — defense-in-depth: the Supabase re-auth returned a user id that didn't match `req.profile.id`. Aborts before any mutation; logs UUIDs only.
- **Confirmation phrase rule.** The user types `delete`; comparison is **trimmed + case-insensitive** on both the client's button-enablement check and the API's authoritative check. The shared helper `matchesDeletionConfirmationPhrase(input)` in `packages/shared/src/schemas/accountDeletion.ts` is the single source of truth — client and server never disagree. iPhone-autocapitalized `"Delete"` passes. The phrase input carries `autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}`.
- **Two scopes under the hood.** `solo` tears down the whole household (swimmers, evaluations, meet times, home pools, lesson swimmer rows, non-terminal outbox rows, coach notifications, batches, invites, members, household; past lessons anonymized, future lessons cancelled then anonymized). `leave` only removes the deleting member's `household_members` row and scrubs their profile — household and other members untouched. The audit-log payload is defensively nulled wherever the deleted profile appears as `actor_id` or `target_profile_id` (ADR 034).
- **External cleanup retry drain.** Runs inside the existing `/internal/cron/tick` handler under the shared cron lease. Picks `account_deletion_jobs` with `status='pending'` and `attempts < ACCOUNT_DELETION_MAX_ATTEMPTS` (defined in `apps/api/src/services/accountDeletion/retry.ts` — 11, one above the email-outbox budget because the deletion drain depends on two upstream services whose outages can last longer), serial, `FOR UPDATE SKIP LOCKED` so overlapping ticks can't double-process. The backoff curve is also defined in `retry.ts`: `min(5 min × 2^(attempts-1), 6 h)` — attempts 1–5 double from 5 min up to 80 min, attempts 6–7 hit 160 and 320 min, attempts 8–10 cap at 6 h. Sum across 10 inter-attempt gaps is ≈28.6 h, so a job spans more than a day before going terminal (covers a Supabase Auth outage that lasts into the next business day). Terminal `'failed'` logs at error level with `event = "account_deletion_cleanup_failed"` and job id only — no coach notification.
- **Paused state (Google integration disconnected / needs reauth).** When the calendar step can't run because Jason's Google OAuth needs reconnecting (Testing-mode refresh token expired, or an out-of-band revoke), the drain writes `next_attempt_at = now() + 5 min` and the literal `last_error = "paused:integration_needs_reconnect"` **without incrementing `attempts`**. Jason's weekly reconnect window does not burn the retry budget; the next tick after he reconnects resolves cleanly. A paused calendar step combined with a real auth-delete failure still counts as a real attempt — the auth step is the one actually broken. See `syncAnonymizedLessonToCalendar`'s `AnonymizedCalendarSyncOutcome` union for the exact paused reasons (`not_active` / `null_tokens` / `invalid_grant`).
- **Past Google Calendar events are anonymized, not deleted.** Future events are deleted (household is gone, slot should clear). Past events are patched to `"Lesson (deleted family)"` title + stored location snapshot + scrubbed description — Jason keeps the historical slot on his calendar but no names, addresses, or deep link back to a non-existent lesson.
- **Public post-deletion page.** `/account/deleted` is unauthenticated and the server action signs the user out before redirecting there. Anyone hitting the URL directly sees the same copy — nothing account-specific lives on the page.
- **Generate invite** (`POST /households/mine/invites`): owner only.
- **List pending invite** (`GET /households/mine/invites`): owner only. Returns metadata only (id, expiresAt, createdAt) — the raw token is a one-time value returned only at generation time and never stored.
- **Revoke invite** (`DELETE /households/mine/invites/:id`): owner only.

All write actions produce an audit log entry.

### Middleware

- `requireHouseholdMember` — looks up the caller's `household_members` row; attaches `req.householdId` and `req.householdRole`; returns 403 if no row exists.
- `requireHouseholdRole(min)` — synchronous check that `req.householdRole` is at least `min` in the `owner > manager > viewer` hierarchy; returns 403 on failure.
- `requireHouseholdSwimmer` — verifies the swimmer in `/:id` belongs to `req.householdId` and is not archived; returns 404 on failure.

## Who sees what

| Data                              | Coach        | Parent (household member)       | Public                            |
| --------------------------------- | ------------ | ------------------------------- | --------------------------------- |
| Swimmer list (roster)             | All active swimmers | Only their own household's swimmers | No |
| Swimmer detail + member contact   | All swimmers | Only their own household's swimmers | No |
| Swimmer ratings, times, progress  | All swimmers | Only their own household's swimmers | Opted-in swimmers, limited fields |
| Coaching priority (per evaluation) | Yes         | Yes — visible by design (see note below) | No                          |
| Skill level descriptors (level copy) | Yes       | Yes — surfaced via `/parent/categories` (see note below) | No                     |
| Coach notes                       | Yes          | No                              | No                                |
| Rating notes (per-skill free-text) | Yes         | No                              | No                                |
| Fault tags                        | Yes          | No                              | No                                |
| Void reasons                      | Yes          | No                              | No                                |
| Edit ratings, times, notes        | Yes          | No                              | No                                |
| Set is_public to true             | No           | Household owner only            | No                                |
| Set is_public to false            | Yes          | Any household member            | No                                |

**Coaching priority (per evaluation):** Visible to parents by design — this is the focus the coach sets for that session, intended for parent awareness. Pending confirmation from Jason.

**Skill level descriptors:** The `/parent/categories` endpoint returns the per-skill `skillLevelDescriptors` map (1–5 copy per skill) so the parent progress page can surface "what Developing looks like for this skill" under the Next-level hint. The copy is coach-authored but written with parents in mind, so it is parent-visible by design. Rating notes, fault tags, and void reasons are the separate per-rating free-text fields — those remain coach-only (see list below).

**Coach identity on the latest coaching priority:** The parent progress response (`GET /swimmers/:id/progress`) includes the authoring coach's **first name only** on `latestCoachingPriority.coachFirstName`, so the parent UI can render "From Coach Jason · Nov 17" above the priority text. The first name is derived server-side from `profiles.full_name` (first whitespace-separated token) in `apps/api/src/routes/parentProgress.ts`. The last name and any other coach profile fields (email, phone, role) are never shipped on this payload. The field is `null` when no `full_name` is on record, and the client falls back to "From your coach".

**Swimmer last name on the parent times-view:** The parent mirror of the Times tab (`GET /swimmers/:id/times-view`) reuses the coach `TimesViewResponse` shape and returns the swimmer's full `lastName`. This is intentional: the route is gated by `requireHouseholdMember` + `requireHouseholdSwimmer`, so the only name a parent ever sees through it is their own swimmer's. Keeping one shared response shape avoids forking the computed payload in `lib/timesView.ts`. The coach-only response fields that *are* restricted (meet-results `MeetResultSwimmerCard.lastName`, `MeetResultStillToEnter.lastName`) stay coach-only because those shapes list other families' swimmers too.

The following fields remain coach-only:
- **Rating notes** (per-skill free-text): never shown to parents.
- **Fault tags**: never shown to parents.
- **Void reasons**: never shown to parents.
- **Coach's last name, email, phone, role, and any other `profiles` field beyond `coachFirstName` on the latest priority**: never shown to parents through the progress route.

## Coach permissions

Coaches access swimmer data through dedicated `/coach/swimmers` routes protected by `requireCoach` middleware. These routes:

- Return all active (non-archived) swimmers, not filtered by household membership
- Include household member contact info (fullName, phone, and the owner's email) on the detail routes — never birth dates or notes. The owner's email surfaces on `/coach/lessons/:id` so Jason can reach the family that booked.
- Allow setting `isPublic` to `false` on any swimmer; setting it to `true` is always a household-owner-only action
- Never expose `publicConsentBy` or `publicConsentAt` fields to the response
- The roster list (`GET /coach/swimmers`) includes `memberNames` (full names of household members) per swimmer — no contact details. This is intentional: the coach needs to know which family a swimmer belongs to.
- The coach booking household search (`GET /coach/households`) also returns `memberFullNames` for each matched household — same rationale. Jason routinely searches by **parent name** rather than swimmer name when a parent texts him to book a lesson ("book Tom's kid for Thursday"), so the search picker needs to match on and display the parent's full name alongside the household name. No contact details (phone, email) are returned by this endpoint; those remain on the swimmer detail route only.
- The swimmer detail (`GET /coach/swimmers/:id`) includes the household's active home pool address. The coach needs the address because lessons take place there. This address is returned only in the per-household context of a single swimmer lookup, except for one coach-only exception: `GET /coach/pool-roster` returns every active approved pool (shared + home) with its address so the drive-times admin table on `/coach/pools` can label the pair rows and surface per-pool retry chips (ADR 044). The roster is coach-only (`requireCoach`) and does not expose `household_id`. Parent-facing endpoints still never return a flat list of home-pool addresses across households.
- **Home pools are managed by the coach on the family page (ADR 040), and the owning parents on `/account/pools` (ADR 044).** Each family can have any number of home pools. Parents can add, rename, edit the address of, set as default, and delete their own household's pools (`/households/me/home-pools`); coaches do all the same operations via `/coach/households/:id/home-pools` and approve/reject parent-added pools that fall beyond the coach's drive-time limit. A family can have at most one `is_default_home_pool` active pool at a time; when set, the booking resolver preselects it over the shared top-priority pool on that family's flows. Shared pools, their priority order, and their closures never apply to home pools. Addresses remain visible only to the owning household and the coach; parent endpoints cannot read another household's home pools (cross-household requests return 404, never 403, so pool id guesses never reveal existence).
- **Coach home-pool routes are not restricted to a coach-household relationship.** `/coach/households/:id/home-pools` and its CRUD siblings (`coachHomePoolsRouter` in `apps/api/src/routes/coachHomePools.ts`) accept any `:id` from any authenticated coach — there is no join to `lessons` / `lesson_swimmers` filtering by the caller. This matches the single-coach model: Jason is the only coach and reviews and approves every family's pools system-wide, the same posture as `GET /coach/pool-roster`. If a second coach account is ever added, these routes must scope to households that coach actually teaches before returning data or writing audit entries. The gate for this change is tracked in the Multi-coach model section of `docs/launch-checklist.md`.
- **Home pool addresses go to Jason's dedicated Axiom calendar in full (ADR 040 supersedes ADR 027).** The Google Calendar `location` field carries `"<name>, <address>, <city>, <state> <zip>"` for home-pool events so Jason gets the "View map" link that makes coach-day navigation sane. Authorized on his own calendar; the event is coach-only, no external sharing is in scope, and the address was already visible to him inside the app.
- **Swimmer first names appear in Google Calendar event titles.** The event's `summary` is `"Swim lesson: <first>"` or `"Swim lesson: <first> & <first>"` so the coach can tell lessons apart at a glance in their calendar. Last names, birth dates, and swimmer ids are never sent. First names alone are the minimum required for the display, but even that is a third-party disclosure of information about minors. Covered by the same Jason-input + kids'-data legal review as the home-pool address decision above. Revisit alongside it. If the review requires names to be removed, the summary falls back to generic `"Swim lesson"` with the roster visible only inside the app via the event description's link back to the lesson detail.
- **Swimmer first names also appear in the parent-facing `.ics` `SUMMARY`.** `formatLessonSummary` in `apps/api/src/services/emails/ics.ts` builds the same `"Swim lesson: <first>"` / `"<first> & <first>"` summary that lands in the parent's own calendar app via the "Add to calendar" button on parent booking emails (served by `GET /calendar/:token`). The disclosure target is different (the parent's calendar, not the coach's) but the shape of the disclosure — first names of minors landing in a third-party calendar surface — is identical. Covered by the same kids'-data legal review as the coach calendar titles above; if the review requires names to be removed, both surfaces collapse to generic `"Swim lesson"` together.
- **The `/calendar/:token` link is only as private as the email it rides in.** The HMAC-signed token in parent booking emails is scoped to one booking's confirmed lessons (ADR not yet written; implementation in `apps/api/src/lib/calendarToken.ts` and `apps/api/src/routes/publicCalendar.ts`). The token is not bound to a household at mint time, so the route cannot tell whether the caller is the household the email was sent to. Anyone who obtains a valid token — chiefly by the parent forwarding the booking email — can hit `/calendar/:token` and read back: the lesson start/end times, the pool location (name, address line, city/state/zip), and each lesson's swimmer first names (via the `.ics` `SUMMARY`). This matches the disclosure the email body itself carries, so forwarding reveals nothing beyond what the forward recipient already has from the email, but the window is open until the last lesson in the booking passes. There is no revocation path; the only mitigation available today is for the parent to not forward the email. If a stronger model is required later, bind the token to `householdId` + require a household-session cookie on the route, or migrate to a per-mint DB row that can be revoked.
- `GET /lessons/available-slots` is accessible to coach tokens (it sits behind `requireUser`, not `requireParent`). Coaches can query availability for any location. This is intentional — the endpoint is read-only and contains no household-private data — and it will be needed when the coach scheduling UI is built.

## Kids' data

- **Birth dates are stored** for swimmers. This differs from the age check at parent signup (where the birth date is verified and then discarded). Swimmer birth dates are required permanently to calculate age groups for competition. See ADR 016.
- **Tracking is always on.** Every swimmer in the system is tracked (times, assessments, progress). There is no opt-out from tracking itself.
- **`is_public` controls public display only.** A swimmer with `is_public = false` is tracked normally but never appears on public leaderboards or pages. Setting `is_public = true` requires explicit consent from the household owner recorded in `public_consent_at` and `public_consent_by`.
- **Only the household owner can set `is_public` to `true`.** The server verifies the authenticated caller is the `owner` of the household that owns the swimmer, then records their profile ID as `public_consent_by` and the current timestamp as `public_consent_at`. The client never supplies these fields. Coaches cannot set `is_public` to `true`.
- **Any household member or the coach can set `is_public` to `false`.** No consent re-check is needed to opt out.
- **Turning `is_public` off keeps the last consent fields as an audit trail.** `public_consent_at` and `public_consent_by` are not cleared when `is_public` is set back to `false`. Turning it back on records new consent by overwriting both fields with the current timestamp and caller. Re-sending `is_public: true` when the swimmer is already public does **not** refresh the consent fields — the existing `public_consent_at` and `public_consent_by` are preserved.
- **Swimmers are soft-deleted via `archived_at`.** Setting `archived_at` to a non-null timestamp hides the swimmer from active views. The row and all associated data are retained.
- **Every swimmer query must exclude archived rows.** All queries against the `swimmers` table must include `WHERE archived_at IS NULL` (Drizzle: `.where(isNull(swimmers.archivedAt))`). There is no DB-level filter enforcing this automatically — it is a required convention for every route.
- **Profiles are never hard-deleted.** Profiles referenced by swimmers or consent records must remain as rows. Account deletion scrubs the profile (`disabled_at`, `full_name = NULL`, `phone = NULL`, placeholder `email`) and hard-deletes the matching Supabase Auth user. See ADR 034 and `docs/plans/account-deletion.md`.
- **Clubs are never deleted, only deactivated.** Setting `is_active = false` on a `clubs` row hides it from new registrations but preserves all existing `swimmer_clubs` references. Hard-deleting a club is blocked by the `ON DELETE RESTRICT` FK on `swimmer_clubs.club_id`.
- Public pages show opted-in swimmers only, as first name and last initial. Never birth date, contact info, or school.
- Never log names, birth dates, emails, or notes.

## Coach alerts (web push)

Coach notifications are delivered via standard Web Push to the coach's registered browsers / installed PWA (ADR 031). Four rules govern what information crosses the push transport:

- **Minimum useful signal on the lock screen.** The push body carries swimmer first name + last initial, day, time, and pool name by default. The coach can broaden to full swimmer name under a per-coach `lock_screen_detail` preference. The server never sends parent contact information, decline reasons, or full home-pool addresses through the push transport. Full detail (parent names, addresses, decline reasons) remains behind the deep link, inside the authenticated app.
- **Payload is scoped to the coach.** Every push row targets exactly one coach profile. Parent-facing push is explicitly out of scope in v1; the `coach_push_subscriptions` table is keyed by profile id so a later parent-facing feature does not require a schema migration, but no parent push is built or sent today.
- **Logs follow the same rule as everywhere else.** No swimmer last names, parent names, email addresses, home addresses, decline reasons, or notes appear in sender log lines. The sender keys off `notification_id`, `category`, `profile_id`, counts, and short transport error summaries.
- **Dead subscriptions clean themselves.** When a push service returns 410 Gone or 404 Not Found, the subscription row is flipped to `is_active = false` and no further pushes are attempted for that endpoint. The `/account` page shows a persistent banner when a coach has zero active subscriptions so a half-configured laptop does not leave the coach blind.
