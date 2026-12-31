# 044 — Real drive times between pools, and parent-added home pools

**Date:** 2026-12-20
**Status:** Accepted
**Related:** ADR 029 (travel-buffer portion superseded), ADR 040 (amends — parent-added home pools), `apps/api/src/lib/slots.ts`, `apps/api/src/services/driveTimes/*`, `apps/api/src/routes/parentHomePools.ts`, `apps/api/src/db/migrations/0115_drive_times_and_parent_pools.sql`, `apps/api/src/db/migrations/0116_parent_home_pool_decided_email_event.sql`, `docs/legal-review.md`

## Context

Until now the slot engine applied a flat 30-minute travel buffer between any two pools (`DEFAULT_TRAVEL_BUFFER_MINUTES` in `apps/api/src/lib/slots.ts`), with per-pair manual overrides in `travel_buffer_overrides`. That number is a guess — it costs bookable slots on close pools and risks double-booking on pools far apart. And home pools stayed coach-managed only (ADR 040), so adding a family pool meant texting Jason.

Jason needs real drive times, auto-recomputed when a pool is added or its address changes, and a way for families to add their own home pool. Pools within a coach-set budget go live immediately with a notification; pools beyond go pending for his approval on the family page. Coach booking stays unconstrained. Manual overrides keep winning. And home-pool addresses now leave the system (to Google Routes), which is a new privacy surface worth an ADR entry + a row in `docs/legal-review.md`.

## Decision

### 1. One table, directional pairs, buffer applied at read time

Replace `travel_buffer_overrides` with **`pool_drive_times`** (migration 0115): one row per directional pair `(from_location_id, to_location_id)` with `minutes INT`, `source` enum `('google', 'manual')`, and `computed_at`. Primary key `(from, to)`. CASCADE on pool delete.

- `google` rows store Google's raw minutes — the slot engine adds `availability_config.drive_time_buffer_minutes` at read time (default 10 min). Changing the buffer is immediate; no recompute.
- `manual` rows are used as entered (no buffer added), always win over a google row for the same pair, and survive `recalculate-drive-times` (only google rows are overwritten).
- Missing pair → the slot engine falls back to `DEFAULT_TRAVEL_BUFFER_MINUTES` (30). The API reports effective source as `'default'` at read time — the enum never stores it.

Existing `travel_buffer_overrides` rows are copied forward as `source='manual'` in the same migration, then the old table is dropped.

### 2. New coach knobs on `availability_config`

- `max_family_pool_drive_minutes INT NOT NULL DEFAULT 30` — compared against a parent-added pool's minimum google drive to any active shared pool at create time.
- `drive_time_buffer_minutes INT NOT NULL DEFAULT 10` — added to `google` rows only, at slot-engine read time.

Both ≥ 0 (CHECK). Both editable from the coach availability settings page.

### 3. Parent-added pool approval model

Add three columns to `lesson_locations` (migration 0115):

- `approval_status pool_approval_status NOT NULL DEFAULT 'approved'` — enum `('approved', 'pending', 'rejected')`.
- `approval_reason TEXT` — populated on reject, nullable on approved.
- `drive_time_failed_at TIMESTAMPTZ` + `drive_time_failed_reason TEXT` — set when the last Google Routes compute for this pool failed; cleared on the next successful recompute.

CHECKs: shared pools (`household_id IS NULL`) must be `approved`; `approval_reason` requires `approval_status <> 'approved'`.

**Visibility:**

- Parents still see every active shared pool through `GET /locations`; they also see their own family's home pools regardless of `approval_status` (with the status in the payload so the UI can label pending/rejected rows).
- The booking resolver + slot queries filter to `approval_status = 'approved'` — pending and rejected rows are not bookable.
- Other families never see a household's home pools (the existing `OR household_id = :mine` guard in `/locations` still applies).

### 4. Google Routes integration

**Method:** Compute Route Matrix on the Routes API — `POST https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix`. Field mask `originIndex,destinationIndex,duration,condition,status`. `travelMode: DRIVE`, `routingPreference: TRAFFIC_AWARE` (not `TRAFFIC_AWARE_OPTIMAL` — premium pricing), `departureTime` set to the next Tuesday at 3 PM America/Los_Angeles (a representative weekday afternoon).

**Address waypoints** (`{ waypoint: { address: "..." } }`). Google geocodes inline. A non-OK status or `condition != ROUTE_EXISTS` is treated as "no route" (routable=false) and doubles as our address-validity check for parent-submitted pools.

**Batching:** each request is capped at 400 origin×destination elements (well under the 625 Google limit). Full-matrix recompute splits into chunks and unions.

**Factory selection** (`apps/api/src/services/driveTimes/index.ts`):

- `APP_ENV=local` or `NODE_ENV=test` → deterministic fake (values ∈ [5, 59] min, non-symmetric, FNV-1a of `"${from}|${to}"`).
- `APP_ENV=dev|prod` with `GOOGLE_ROUTES_API_KEY` → real client.
- `APP_ENV=dev|prod` without a key → null-service: every call returns empty cells so the slot engine falls back to 30-min default. **Never falls back to the fake in prod** — a fake answer is worse than no answer when scheduling real lessons.

**Google Cloud setup (Jason):**

1. Enable **Routes API** in the existing GCP project (same as Calendar OAuth).
2. Confirm billing is attached (Routes requires it; Calendar does not).
3. APIs & Services → Credentials → Create API key, name `swim-app-routes-server`. Application restrictions: **None** (Railway's egress IPs rotate; the key only lives on the API). API restrictions: **Routes API only**.
4. Paste into Railway → `swim-app-api` (dev + prod) → Variables → `GOOGLE_ROUTES_API_KEY`. Rotate yearly.

**Cost:** ~$5 per 1,000 elements on the "Compute Route Matrix — Traffic Aware" SKU. A 20-pool roster costs ~$0.19 to add one pool and ~$1.90 for a full backfill. The $200/month free credit covers normal usage.

### 5. Compute flow — never call Google inside a DB transaction

**Coach create/edit (shared or home pool):** insert/update in one transaction, then `recomputePoolDriveTimes(poolId)` runs AFTER the tx commits. On success: persist the google cells (manual rows untouched) and clear the failure flag. On Google failure: set `drive_time_failed_at` + reason; the pool is already visible, the UI offers a retry chip.

**Parent create:** opposite order — call Google FIRST (routability check + full matrix). If the route can't be found the request is rejected with 422 `address_not_routable` and no row is written. On success, one transaction inserts the pool (`approval_status` decided from min drive to any shared pool vs `max_family_pool_drive_minutes`), the directional drive-time rows, the audit row, and a `parent_pool_added` coach notification.

**Coach "Recalculate drive times"** (`POST /coach/drive-times/recalculate`) runs the full matrix across every active pool and upserts google rows, preserving manuals.

### 6. New endpoints

| Method | Path | Notes |
|---|---|---|
| GET | `/coach/drive-times` | List every stored pair, source + minutes + computed_at. |
| PUT | `/coach/drive-times/:fromId/:toId` | Upsert a manual override (minutes). Named-pool pairs only. |
| DELETE | `/coach/drive-times/:fromId/:toId` | Remove a manual override — google falls back if any, else 30 min. |
| POST | `/coach/drive-times/recalculate` | Full-matrix recompute + persist. |
| GET | `/households/me/home-pools` | List this family's pools. |
| POST | `/households/me/home-pools` | Parent create (Google-first, then tx). Manager role minimum. |
| PATCH | `/households/me/home-pools/:poolId` | Rename, flip default, or edit address. Address edits re-run Google + the max-drive approval check exactly like POST; within-limit stays approved, beyond goes pending, Google unreachable goes pending with `drive_time_failed_at`. 409 `home_pool_address_change_blocked` when upcoming lessons still reference the pool (rename-only still succeeds). |
| DELETE | `/households/me/home-pools/:poolId` | Soft-delete; 409 `home_pool_hide_blocked` when upcoming lessons still reference the pool. Cross-household 404. |
| POST | `/coach/households/:id/home-pools/:poolId/approve` | Flip pending → approved. Optional reason (audit-only). |
| POST | `/coach/households/:id/home-pools/:poolId/reject` | Flip pending → rejected with a required reason. |

Approve and reject both enqueue a `parent_home_pool_decided` email to the family's owners + managers (migration 0116 adds the new event to `lesson_email_outbox` with the same household-scoped carve-outs `balance_adjusted` uses). The sender uses a plain-text template for v1; a React Email template is deferred.

### 7. Notification category + coach email settings

Add `parent_pool_added` to `coach_notifications.category` CHECK (migration 0115), with the "neither lesson nor batch" scope rule the balance/account events already use. Payload: `{ householdId, poolId, poolName, status: 'auto_approved' | 'pending', driveMinutes }`. Click-url: `/coach/families/:householdId`. The ADR 031 drain picks it up with the standard push + daily-summary flow.

The parent-facing approve/reject email is `parent_home_pool_decided` (migration 0116). Migration 0116 also carries forward `password_changed` and `coach_linked_swimmer` in the event + scope + bulk-pair CHECKs, since those were already in the DB but missing from the schema's CHECK text (pre-existing drift — fixed here).

### 8. Privacy — home pool addresses leave the system

Parent-submitted and coach-managed home pool addresses are now sent to Google Routes for geocoding. This is net-new PII egress and is documented in `docs/legal-review.md` alongside the pre-existing calendar-description address exposure (ADR 040), Stripe payment data, minors' data, etc. No address is logged — the google client's error messages are truncated to 200 chars.

## Consequences

- Migrations 0115 + 0116 land together on dev and prod.
- Shared schema renames `TravelBufferOverride*` → `DriveTime*`. Web code never used the old names directly outside the coach pools page (easy rewire).
- `SlotParams.travelBufferOverrides` → `SlotParams.driveTimes`. Callers in `lessons.ts`, `coachLessons.ts`, `batchBooking.ts`, `poolAutoMove.ts`, and `coachBookingWarnings.ts` all updated in the same change.
- New env var `GOOGLE_ROUTES_API_KEY` — optional everywhere; missing on dev/prod = 30-min default fallback. Documented in `apps/api/.env.example`.
- Family emails use the existing `lesson_email_outbox` transactional outbox. The v1 template is text-only; a styled React Email component can land later without further migration.

## Rollout

1. Merge the feature branch with migrations 0115 + 0116.
2. Jason enables Routes API in GCP and sets `GOOGLE_ROUTES_API_KEY` in Railway dev first, then prod.
3. From `/coach/pools`, tap **Recalculate drive times** to seed every active pair.
4. Confirm the drive-times table renders expected values; set manual overrides where Google's number is wrong.
5. Announce parent home-pool self-service in the next release notes.

## Amendment 2026-12-29: every new home pool starts pending

Sections 3 and 5 let a parent-added pool go live by itself when it was within `max_family_pool_drive_minutes` of a shared pool. That is no longer true. `POST /households/me/home-pools` always inserts `approval_status = 'pending'`, however close the pool is and however many pools the family already has, and only the coach's approve endpoint can change it to `approved`.

`max_family_pool_drive_minutes` now applies to address edits only: a pool the coach already approved stays approved when its new address is within the limit. Editing a pending or rejected pool always lands as `pending`, so an edit can't skip the coach's decision.

Older `parent_pool_added` notifications can still carry `status: 'auto_approved'`; new ones are always `pending`.

Section 3 said pending and rejected pools are not bookable, but the booking routes only checked that the pool was active. Bookings (single, several dates, weekly) and moves to a different pool now return 422 `home_pool_not_approved` for them, for families and the coach alike, and the booking and reschedule pages don't offer them. This replaces "Coach booking stays unconstrained" in the Context as far as pool approval goes; the coach can still override availability warnings. A lesson already at such a pool can still change time there, for example after a family edits the pool's address.

Rejected pools are kept as `rejected`, not deleted, so the family can see the decision and the coach can still approve the pool later. Rejecting a pool never changes the family's approved default.

An unapproved pool never replaces an approved default. If a parent asks for that when adding or editing a pool, the approved default stays, the page says so, and the family can switch after approval. With no approved default, the flag is set right away as before.

## Amendment 2026-12-31: a new address needs approval again

This replaces the address-edit rule in the 2026-12-29 amendment. Any address change a parent makes puts the pool back to `pending`, however close the new address is, and rings the coach's bell. A rename or a default change still keeps the approval. The coach's own address edits don't change the approval.

`max_family_pool_drive_minutes` no longer decides anything. The column and the API field stay, since dropping them needs a migration, but the setting is gone from the coach's Drive settings card.

Parents still can't change the address of a pool, or delete it, while it has upcoming lessons. That check used to run before the change was saved, so a booking made in between could end up at a moved or deleted pool. Now every booking path (single, several dates, weekly, coach, and moving a lesson to another pool) shares the `home-pools:<householdId>` advisory lock, and hiding, deleting or moving a pool takes it alone. A booking already in progress finishes first, and the pool change is then blocked with the list of lessons. If the pool change was first, the booking gets 422 `pool_unavailable`. The lock comes before the `lesson-day` and `household-balance` locks everywhere.

The coach's approve note is private. It stays in the audit log and is never put in the family's email. The reject note still goes to the family.
