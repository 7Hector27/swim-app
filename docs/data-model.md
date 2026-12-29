# Data model

## Tables

### `profiles`

One row per authenticated user. Created automatically by the `on_auth_user_created` trigger when a new row is inserted into `auth.users`.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | — | Primary key; mirrors `auth.users.id` (set by the `on_auth_user_created` trigger). Per ADR 034, the FK to `auth.users` was dropped so the scrubbed profile row can survive the hard-delete of its auth user during account deletion. |
| `role` | `user_role` | no | `parent` | Enum: `coach`, `parent` |
| `full_name` | `text` | yes | — | Populated from `raw_user_meta_data` at signup. Scrubbed to `NULL` on account deletion (ADR 034). |
| `phone` | `text` | yes | — | Scrubbed to `NULL` on account deletion. |
| `age_attested_at` | `timestamptz` | yes | — | Set when a parent attests they are 18+. Scrubbed to `NULL` on account deletion. |
| `disabled_at` | `timestamptz` | yes | — | Non-null means the account is deleted (ADR 034). `requireUser` returns `401` on any request whose profile has this set, so stale access tokens stop working the instant the deletion transaction commits. |
| `email` | `text` | yes | — | Mirror of `auth.users.email`, kept in sync by the `on_auth_user_created` and `on_auth_user_updated` triggers. Read-only from app code; the API uses this for parent-email recipient resolution. See ADR 028. |
| `email_verified_at` | `timestamptz` | yes | — | Mirror of `auth.users.email_confirmed_at`. Non-null means the parent completed email verification. The booking-email sender only sends to profiles where this is non-null. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Updated automatically on any change |

RLS is enabled. Policies TBD.

---

### `households`

One row per household. Created atomically with the owner's profile by the `on_auth_user_created` trigger.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `name` | `text` | no | — | Derived from the last word of the owner's full name at signup (e.g. "Smith household"). Falls back to "My household". |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Updated automatically on any change |

RLS is enabled. Policies TBD.

---

### `household_members`

Links a profile to a household with a role.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `household_id` | `uuid` | no | — | PK component; FK → `households.id` (cascade on delete) |
| `profile_id` | `uuid` | no | — | PK component; FK → `profiles.id` (restrict on delete) |
| `role` | `household_role` | no | — | Enum: `owner`, `manager`, `viewer` |
| `joined_at` | `timestamptz` | no | `now()` | |

Constraints:
- Composite primary key `(household_id, profile_id)` — a profile can only belong to one household (also enforced by `UNIQUE (profile_id)`).
- `UNIQUE (household_id) WHERE role = 'owner'` — exactly one owner per household.

RLS is enabled. Policies TBD.

**Role permissions:**

| Action | viewer | manager | owner |
|---|---|---|---|
| View swimmers | ✓ | ✓ | ✓ |
| Set `is_public: false` on a swimmer | ✓ | ✓ | ✓ |
| Create / edit swimmer fields | — | ✓ | ✓ |
| Set `is_public: true` on a swimmer | — | — | ✓ |
| Archive (delete) a swimmer | — | — | ✓ |

---

### `household_audit_log`

Append-only log of significant household events.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `household_id` | `uuid` | no | — | FK → `households.id` (cascade on delete) |
| `actor_id` | `uuid` | no | — | FK → `profiles.id` (restrict on delete). Profile that performed the action. |
| `action` | `text` | no | — | e.g. `household_created`, `swimmer_added` |
| `target_profile_id` | `uuid` | yes | — | FK → `profiles.id` (restrict on delete). Set for member-management events. |
| `target_swimmer_id` | `uuid` | yes | — | FK → `swimmers.id` (restrict on delete). Set for swimmer events. |
| `new_role` | `household_role` | yes | — | Set when a member's role changes. |
| `payload` | `jsonb` | yes | — | Opaque JSON payload for events whose detail doesn't fit the shared columns. Used by ADR 029's `lesson_booked_by_coach` and `lesson_moved_by_coach` to record the server-computed override warnings alongside the lesson id, and by `lesson_rescheduled_by_coach` for standard coach reschedules (lesson id, previous and new start/location/duration — no override). Mirrors `coach_audit_log.payload`. Keep usage sparse. Migration 0054. |
| `created_at` | `timestamptz` | no | `now()` | |

RLS is enabled. Policies TBD.

---

### `coach_audit_log`

Append-only log of significant coach-level events. Same shape and conventions as `household_audit_log` minus `household_id` plus `coach_id`. Kept general so future coach-level events can share it without a new table. See ADR 027.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `coach_id` | `uuid` | no | — | FK → `profiles.id` (restrict on delete). The coach the event is about. |
| `actor_id` | `uuid` | no | — | FK → `profiles.id` (restrict on delete). Profile that performed the action. For integration events, `coach_id = actor_id`. |
| `action` | `text` | no | — | e.g. `calendar_connected`, `calendar_disconnected`, `calendar_reconnected`, `calendar_sync_retried` |
| `target_profile_id` | `uuid` | yes | — | FK → `profiles.id` (restrict on delete). Reserved for future use; unused by integration events. |
| `target_swimmer_id` | `uuid` | yes | — | FK → `swimmers.id` (restrict on delete). Reserved; unused here. |
| `new_role` | `household_role` | yes | — | Reserved; unused here. |
| `created_at` | `timestamptz` | no | `now()` | |

Index: `(coach_id, created_at DESC)`.

RLS is enabled. Policies TBD.

---

### `lesson_email_outbox`

Transactional outbox for parent-facing booking emails. One row per state transition — per lesson for `lesson_*`/`booking_*`/`request_*` events, per batch for the three `batch_*` events (added in migration 0055 per ADR 030). Written inside the same `db.transaction()` as the lesson or batch change (CLAUDE.md's audit-log rule). Drained by the post-commit microtask sender and the `POST /internal/cron/tick` drain. See ADR 028 and ADR 030.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `lesson_id` | `uuid` | yes | — | FK → `lessons.id` (`ON DELETE RESTRICT`). Non-null for per-lesson events; null for batch events. Became nullable in migration 0055. |
| `batch_id` | `uuid` | yes | — | FK → `booking_batches.id` (`ON DELETE RESTRICT`). Non-null for batch events; null for per-lesson events. Added in migration 0055. The `lesson_email_outbox_scope_exactly_one` CHECK enforces that each row sets exactly one of `lesson_id` / `batch_id`. |
| `event` | `text` | no | — | CHECK IN (`booking_requested`, `lesson_confirmed`, `request_declined`, `request_expired`, `lesson_canceled`, `lesson_rescheduled`, `batch_booked`, `batch_approved`, `batch_canceled`, `coach_booking_request`). `coach_booking_request` is the email backup sent to the coach when a new booking request lands and the coach has zero active push subscriptions (migration 0057 per ADR 031). |
| `sequence` | `integer` | no | — | Per-(`lesson_id`, `event`) counter for per-lesson rows and per-(`batch_id`, `event`) counter for batch rows. Two partial unique indexes enforce the dedup separately in each namespace. |
| `recipient_profile_ids` | `uuid[]` | no | — | Snapshot of household owner + manager profile ids at write time. Email verification re-checked at send time. |
| `ics_method` | `text` | yes | — | `REQUEST`, `CANCEL`, or NULL. NULL means "no `.ics` attached" — used for `booking_requested` and decline/expire from pending. Paired with `ics_sequence` (both or neither). |
| `ics_sequence` | `integer` | yes | — | Snapshot of `lessons.calendar_sequence` at write time. First REQUEST ships 0. |
| `payload` | `jsonb` | no | — | Frozen render inputs (swimmer first names, LA-formatted date/time, location, deep link, etc). Scrubbed to `{_scrubbed_at}` by the cron retention pass once the row is terminal and >30 days old. |
| `status` | `text` | no | `'pending'` | CHECK IN (`pending`, `sending`, `sent`, `failed`, `skipped`, `superseded`, `abandoned`). `sent`, `skipped`, `superseded`, and `abandoned` are terminal. `abandoned` is assigned by the drain to a `failed` row 7 days after `created_at` so retries stop and the payload becomes a 30-day scrub candidate alongside the other terminal states (migration 0053). |
| `attempts` | `integer` | no | `0` | Incremented on every attempt that reaches the transport call. |
| `claimed_until` | `timestamptz` | yes | — | Non-null only while `status='sending'`. Set to `now() + interval '2 minutes'`; expired claims are recoverable by the next cron tick. |
| `last_error` | `text` | yes | — | Short transport error summary. No names, addresses, or email bodies. |
| `last_attempt_at` | `timestamptz` | yes | — | Set on every attempt. |
| `next_attempt_at` | `timestamptz` | no | `now()` | Backoff schedule. On failure the sender sets this to `now() + min(2^attempts, 30) minutes`. |
| `sent_at` | `timestamptz` | yes | — | Set once on first 2xx. |
| `provider_message_id` | `text` | yes | — | Resend returned id. Null when SMTP (Mailpit) is in use. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated |

Constraints:
- Partial `UNIQUE (lesson_id, event, sequence) WHERE lesson_id IS NOT NULL` — dedup key for per-lesson rows (migration 0055).
- Partial `UNIQUE (batch_id, event, sequence) WHERE batch_id IS NOT NULL` — dedup key for batch rows (migration 0055).
- CHECK `lesson_email_outbox_scope_exactly_one`: exactly one of `lesson_id` / `batch_id` is non-null (migration 0055).
- CHECK: `(ics_method IS NULL) = (ics_sequence IS NULL)`. For batch rows both are NULL; the renderer reads per-lesson sequences from `payload.lessons[]` instead.
- CHECK: `(status = 'sending') = (claimed_until IS NOT NULL)`.

Indexes:
- Partial index on `(next_attempt_at)` `WHERE status IN ('pending','failed','sending')` — the drain hot path.
- `(lesson_id, created_at DESC)` for debugging per-lesson timelines.
- `(batch_id, created_at DESC)` for debugging per-batch timelines (migration 0055).

RLS is enabled. Policies TBD.

---

### `cron_leases`

Single-writer gate for the cron tick. One row per lease name (currently only `cron/tick`). Protects against two overlapping `POST /internal/cron/tick` invocations (rolling deploy, overlapping manual runs) stepping on each other. Added in migration 0066.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `name` | `text` | no | — | Primary key. One row per pass name (e.g. `cron/tick`). |
| `held_until` | `timestamptz` | yes | — | Non-null only while the lease is held. The row stays after release so acquire is always an UPDATE, never an INSERT race. |
| `held_by` | `text` | yes | — | Short identifier of the current holder (currently the request id) for log correlation. No PII. |
| `updated_at` | `timestamptz` | no | `now()` | Bumped on every acquire / release. |

**Acquisition** is a single `INSERT ... ON CONFLICT (name) DO UPDATE SET held_until=..., held_by=... WHERE held_until IS NULL OR held_until < now()` with `RETURNING`. A non-matching `WHERE` returns zero rows — the caller treats that as "held by someone else" and the handler returns `200 { skipped: true }`. An expired lease matches the `WHERE` and is taken over, so a crashed holder self-heals on the next tick.

We deliberately do **not** use `pg_advisory_lock`. `postgres-js` pools connections, so a session-scoped advisory lock can be acquired on one connection and never released from another — leaking the lock forever.

---

### `booking_batches`

One row per batch-booked submission (parent-created via `POST /lessons/batch`). The row is immutable after insert; member lessons' lifecycle (reschedule, cancel, individual approval) is independent of the batch. `lessons.batch_id` links each generated lesson back to the batch. See ADR 030 and `docs/plans/batch-booking.md`.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `household_id` | `uuid` | no | — | FK → `households.id` (`ON DELETE RESTRICT`). |
| `created_by` | `uuid` | no | — | FK → `profiles.id`. The parent who submitted the batch. |
| `mode` | `text` | no | — | CHECK IN (`manual`, `weekly`). |
| `weekly_pattern` | `jsonb` | yes | — | Non-empty array of `{ weekday, timeOfDay, durationMinutes }`. Non-null only when `mode='weekly'`. Each entry's length is independent so a batch can mix 30, 45, and 60-minute lessons. Validated against `StoredWeeklyPatternSchema` (shared Zod) on write and read. Added in migration 0056; replaces the aligned `weekly_pattern_weekdays` and `weekly_pattern_times` arrays that migration 0055 introduced. |
| `weekly_start_date` | `date` | yes | — | LA calendar date of the first candidate week. Non-null only when `mode='weekly'`. |
| `weekly_weeks` | `integer` | yes | — | Number of weeks the parent requested. Non-null only when `mode='weekly'`. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated. Reserved; nothing writes to it in v1. |

Constraints:
- CHECK `booking_batches_mode_valid`: `mode IN ('manual', 'weekly')`.
- CHECK `booking_batches_weekly_fields_pair`: when `mode='weekly'`, `weekly_pattern` is non-null, `jsonb_typeof` is `array`, `jsonb_array_length >= 1`, and `weekly_start_date` + `weekly_weeks` are non-null. When `mode='manual'`, all three are null.

Indexes:
- `(household_id, created_at DESC)` for dashboard listing.

RLS is enabled. Policies TBD.

---

### `coach_calendar_integrations`

One row per coach while a Google Calendar integration exists. Created on first connect, updated on reconnect, and preserved through disconnect as `status = 'disconnected'` (token material cleared, calendar id retained for the next connect). Persists through the `needs_reconnect` state too so the dedicated calendar id and settings survive a revoked token. The row is only deleted via a `coach_profile_id` FK cascade when the profile itself is deleted. See ADR 027.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `coach_profile_id` | `uuid` | no | — | FK → `profiles.id` (cascade on delete). `UNIQUE` → at most one integration per coach. |
| `provider` | `text` | no | `'google'` | Forward-looking; today only `'google'` is written. |
| `status` | `text` | no | `'active'` | CHECK IN ('active', 'needs_reconnect', 'disconnected'). Non-existence of the row = never connected; a `'disconnected'` row maps to not-connected externally but retains the calendar id. |
| `google_calendar_id` | `text` | no | — | Returned by `calendars.insert` on first connect; reused on reconnect (whether after `needs_reconnect` or `disconnected`) when the calendar still exists in Google. |
| `google_account_email` | `text` | yes | — | For the status card. Null when Google omitted the id_token or its `email` claim (migration 0046). Also nulled on disconnect — only needed while the UI shows "Connected as *email*" (active) or "Reconnect *email*" (needs_reconnect). |
| `scope` | `text` | yes | — | OAuth scope granted. Non-null when `status` is `'active'`/`'needs_reconnect'`; nulled on disconnect (migration 0047). |
| `refresh_token_ciphertext` | `bytea` | yes | — | AES-256-GCM ciphertext. Nulled on disconnect (migration 0047). |
| `refresh_token_iv` | `bytea` | yes | — | 12-byte GCM nonce. Nulled on disconnect. |
| `refresh_token_tag` | `bytea` | yes | — | 16-byte GCM auth tag. Nulled on disconnect. |
| `refresh_token_key_version` | `integer` | yes | — | Enables key rotation. Nulled on disconnect (migration 0047 also drops the default). |
| `connected_at` | `timestamptz` | no | `now()` | Set on first successful connect; preserved through reconnect. |
| `last_sync_attempted_at` | `timestamptz` | yes | — | Updated on every sync call. |
| `last_sync_succeeded_at` | `timestamptz` | yes | — | Updated only on 2xx. |
| `last_full_reconcile_at` | `timestamptz` | yes | — | Set when a full sync pass completes. The cron tick promotes a tick's light pass to a full pass when this is >24h old. Migration 0050. |
| `sync_run_started_at` | `timestamptz` | yes | — | Set when a backfill or retry run starts, cleared in a `finally` block when it ends (crash or normal). The status endpoint reports `syncRunInProgress=false` when this is older than 2 minutes with no fresh `last_sync_attempted_at` progress, OR older than 10 minutes regardless of progress (hard cutoff), so a crashed/stuck run doesn't pin the UI's syncing banner. Migration 0049. |
| `needs_reconnect_since` | `timestamptz` | yes | — | Set when a refresh returns `invalid_grant`; cleared on successful reconnect. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated. |

Index: `UNIQUE (coach_profile_id)`.

RLS is enabled. Policies TBD.

---

### `coach_notifications`

Transactional outbox for coach push notifications. One row per state-change event; written inside the same `db.transaction()` as the state change it records. The row powers both push delivery and the coach's in-app notification list. Drained by the post-commit microtask sender and the `POST /internal/cron/tick` push drain. Added in migration 0057. See ADR 031.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `profile_id` | `uuid` | no | — | FK → `profiles.id` (`ON DELETE RESTRICT`). Keyed by profile (not coach) so a future parent-facing push feature shares the table. |
| `category` | `text` | no | — | CHECK IN (`booking_request`, `request_expiring_soon`, `parent_change`, `calendar_disconnected`, `auto_approved_summary`, `daily_summary`). |
| `urgency` | `text` | no | — | CHECK IN (`standard`, `urgent`). Server-computed: `urgent` when the affected lesson's `starts_at` is before midnight tomorrow in LA. Drives the UI accent and the Web Push `urgency` header. The quiet-hours bypass is a separate send-time gate (`starts_at < now()+12h`), not this flag. |
| `lesson_id` | `uuid` | yes | — | FK → `lessons.id` (`ON DELETE RESTRICT`). Set for per-lesson categories. |
| `batch_id` | `uuid` | yes | — | FK → `booking_batches.id` (`ON DELETE RESTRICT`). Set when the alert describes a batch. |
| `payload` | `jsonb` | no | — | Frozen render inputs. The push body is composed at send time from this plus the coach's `lock_screen_detail` setting so a preference change does not retroactively repaint a scheduled push. Scrubbed to `{_scrubbed_at}` by the cron retention pass once the row is terminal and >30 days old. |
| `click_url` | `text` | no | — | Deep link the service worker opens on tap. Scrubbed by the retention pass alongside `payload`. |
| `tag` | `text` | no | — | Notification tag the push service uses to collapse successive pushes on the device. `lesson:<id>`, `batch:<id>`, `calendar-disconnected:<coachId>`, `daily-summary:<dateLocal>`. |
| `read_at` | `timestamptz` | yes | — | Set by `POST /coach/notifications/:id/read`. The in-app list sorts unread-first. |
| `push_status` | `text` | no | `'pending'` | CHECK IN (`pending`, `held`, `summarized`, `sending`, `sent`, `failed`, `skipped`, `superseded`, `abandoned`). `held` is the quiet-hours release-pending state; `summarized` is terminal and means the daily summary covers the alert so no individual push fires. |
| `release_at` | `timestamptz` | yes | — | Non-null only when `push_status='held'`. Set to the end of the coach's quiet-hours window in LA, resolved to UTC. |
| `push_attempts` | `integer` | no | `0` | Incremented on every attempt that reaches the transport layer. |
| `push_claimed_until` | `timestamptz` | yes | — | Non-null only while `push_status='sending'`. Set to `now() + 2 minutes`. Expired claims are recoverable by the next drain. |
| `push_last_error` | `text` | yes | — | Short transport error summary. No names, no addresses, no endpoint URLs. |
| `push_last_attempt_at` | `timestamptz` | yes | — | |
| `push_next_attempt_at` | `timestamptz` | no | `now()` | Backoff schedule. On failure the sender sets this to `now() + min(2^attempts, 30) minutes`. |
| `push_sent_at` | `timestamptz` | yes | — | Set once when at least one subscription accepted the push with a 2xx. |
| `delivered_subscription_count` | `integer` | no | `0` | Per-row counter of subscriptions that accepted this push. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated. |

Constraints:
- CHECK on `category`, `urgency`, `push_status`.
- CHECK `(push_status='sending') = (push_claimed_until IS NOT NULL)`.
- CHECK `(push_status='held') = (release_at IS NOT NULL)`.
- CHECK scope: `category IN ('booking_request','request_expiring_soon','parent_change','auto_approved_summary')` requires exactly one of `lesson_id`/`batch_id` to be non-null; `category IN ('calendar_disconnected','daily_summary')` requires both to be null.
- Partial unique index on `(profile_id, lesson_id, category) WHERE lesson_id IS NOT NULL` — enforces one `request_expiring_soon` reminder per lesson across cron ticks.
- Partial unique index on `(profile_id, batch_id, category) WHERE batch_id IS NOT NULL`.
- Partial unique index on `(profile_id, (payload->>'dateLocal')) WHERE category = 'daily_summary'` — the durable idempotency key for the daily summary.

Indexes:
- Partial index on `(push_next_attempt_at) WHERE push_status IN ('pending','failed','sending')` — drain hot path.
- Partial index on `(release_at) WHERE push_status = 'held'` — `releaseHeldCoachNotifications` lookup.
- `(profile_id, read_at NULLS FIRST, created_at DESC)` — in-app list.
- `(profile_id, created_at DESC)` — timeline debug.

RLS is enabled. Policies TBD.

---

### `coach_push_subscriptions`

One row per browser push subscription per device. Rows are per profile (not coach-only) so a future parent-facing push feature uses the same table. Only 404 Gone / 410 Not Found from the push service deactivate a row; VAPID or other signature errors leave the row intact and fail the send with backoff. Added in migration 0057. See ADR 031.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `profile_id` | `uuid` | no | — | FK → `profiles.id` (`ON DELETE CASCADE`). |
| `endpoint` | `text` | no | — | Push service endpoint URL. Unique with `profile_id` — the same browser re-subscribing to the same endpoint is an idempotent upsert; a new endpoint creates a new row. |
| `p256dh` | `text` | no | — | Base64url public key from `PushSubscription.getKey('p256dh')`. |
| `auth` | `text` | no | — | Base64url auth secret from `PushSubscription.getKey('auth')`. |
| `user_agent` | `text` | yes | — | Captured from the register request's `User-Agent` header. Rendered on `/account` as a short label derived at display time. |
| `is_active` | `boolean` | no | `true` | Flipped to `false` **only** on 404/410 from the push service. VAPID / signature errors, 400, 403, 413, 429, and 5xx keep the row active and fail the send with backoff. |
| `removed_reason` | `text` | yes | — | CHECK IN (`gone`, `coach_disabled`). Non-null only when `is_active=false`. |
| `last_delivery_at` | `timestamptz` | yes | — | Updated on every 2xx push delivery. |
| `last_failure_at` | `timestamptz` | yes | — | Updated on every non-2xx response from the push service. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated. |

Constraints:
- `UNIQUE (profile_id, endpoint)` — a browser's endpoint is unique per profile.
- CHECK pair: `is_active=false` is required to set `removed_reason`.

Index: `(profile_id, is_active)` — the sender's fan-out query.

RLS is enabled. Policies TBD.

---

### `coach_notification_preferences`

One row per profile. **Rows are created lazily on first read** via `getOrCreateCoachNotificationPreferences(profileId)` — `INSERT ... ON CONFLICT DO NOTHING` — not by a signup trigger. Reads from the sender, settings endpoints, and `/account` all go through this helper. Added in migration 0057. See ADR 031.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `profile_id` | `uuid` | no | — | PK; FK → `profiles.id` (`ON DELETE CASCADE`). |
| `booking_request_enabled` | `boolean` | no | `true` | |
| `booking_request_email_backup_enabled` | `boolean` | no | `true` | When the coach has zero active push subscriptions, the sender writes a `lesson_email_outbox` row with `event='coach_booking_request'` instead of a push. |
| `request_expiring_soon_enabled` | `boolean` | no | `true` | |
| `parent_change_enabled` | `boolean` | no | `true` | |
| `auto_approved_mode` | `text` | no | `'summary'` | CHECK IN (`off`, `summary`, `immediate`). Default rolls auto-approved rows into the daily summary count. `calendar_disconnected` has no toggle. |
| `daily_summary_enabled` | `boolean` | no | `true` | When true, held alerts move to `summarized` on release and are counted in the summary; when false, held alerts release individually. |
| `daily_summary_time_local` | `time` | no | `'08:00'` | LA-local time. The compose pass fires when `now()@LA >= this value` AND no row for the coach + today's LA date exists. |
| `quiet_hours_enabled` | `boolean` | no | `true` | |
| `quiet_hours_start_local` | `time` | no | `'21:00'` | |
| `quiet_hours_end_local` | `time` | no | `'07:00'` | When `end < start`, the window crosses midnight — the sender's time check handles both forms. |
| `lock_screen_detail` | `text` | no | `'first_initial'` | CHECK IN (`first_initial`, `full_name`). Governs the push body string the renderer emits. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated. |

RLS is enabled. Policies TBD.

---

### `swimmers`

One row per swimmer. Swimmers are **never hard-deleted** — use `archived_at` to soft-delete.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `first_name` | `text` | no | — | |
| `last_name` | `text` | no | — | |
| `birth_date` | `date` | no | — | Stored for age-group calculation. See ADR 016. |
| `sex` | `sex` | no | — | Enum: `female`, `male`. Competition category, not identity. |
| `is_public` | `boolean` | no | — | No server default; the UI must collect explicit parent consent. |
| `public_consent_at` | `timestamptz` | yes | — | Timestamp of public opt-in. Required when `is_public` is true. |
| `public_consent_by` | `uuid` | yes | — | FK → `profiles.id` (restrict on delete). Profile that gave consent. Must be the household owner. |
| `archived_at` | `timestamptz` | yes | — | Null = active. Set to soft-delete a swimmer. |
| `household_id` | `uuid` | yes | — | FK → `households.id` (restrict on delete). The household this swimmer belongs to. Nullable since ADR 038: coach-created swimmers start unlinked (null) until a coach links or a parent claims them. Must be non-null for `is_public = true` (see constraint). |
| `coach_created_by` | `uuid` | yes | — | FK → `profiles.id` (restrict on delete). Set to the authoring coach when the swimmer was coach-created. Cleared on link / claim. Carries the "created by Coach X" context for the claim page and the coach-side audit payload. Partial index `swimmers_unlinked_idx` keys on `(coach_created_by)` where `household_id IS NULL AND archived_at IS NULL` to list unlinked swimmers cheaply. See ADR 038. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Updated automatically on any change |

RLS is enabled. Policies TBD.

Constraints:
- `CHECK (public_consent_required)` — when `is_public` is true, both `public_consent_at` and `public_consent_by` must be non-null **and `household_id` must be non-null**. An unlinked swimmer can never be public (ADR 038).
- `CHECK (household_id IS NOT NULL OR coach_created_by IS NOT NULL)` — a swimmer must be either household-owned or coach-created. ADR 038.

**Notes:**
- `is_public` controls whether a swimmer appears on public leaderboards. When set to `true`, `public_consent_at` and `public_consent_by` must also be set, and the swimmer must have a household.
- Birth dates are stored (unlike profile birth dates, which are discarded after the age check). They are needed to determine age groups for competition. See ADR 016.
- Rewriting `swimmer_id` on `evaluation_sessions` / `skill_ratings` is gated by the `swim_app.allow_coach_swimmer_rewrite` session variable (ADR 038 §1.6) — only the coach-created-swimmer merge and hard-delete handlers may set it.

---

### `clubs`

Known swim clubs. Used for the swimmer registration dropdown.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `name` | `text` | no | — | Unique |
| `is_active` | `boolean` | no | `true` | Inactive clubs are hidden from new registrations but kept for historical rows |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Updated automatically on any change |

RLS is enabled. Policies TBD.

**Seed rows:** the real Orange County club list — see `0036_real_clubs.sql`. The
early `[Club 1]` / `[Club 2]` placeholders were marked `is_active = false` in that
same migration and never referenced by any swimmer; they do not exist in the
manual or test stacks today.

---

### `swimmer_clubs`

Associates a swimmer with either a known club (via `club_id`) or a free-text club name (`other_club_name`). Exactly one of the two must be set — enforced by a `CHECK` constraint.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `swimmer_id` | `uuid` | no | — | FK → `swimmers.id` (cascade on delete) |
| `club_id` | `uuid` | yes | — | FK → `clubs.id` (restrict on delete). Null when `other_club_name` is set. |
| `other_club_name` | `text` | yes | — | Free-text fallback when the club is not in the list. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Updated automatically on any change |

Constraints:
- `CHECK (exactly_one_club)` — `(club_id IS NOT NULL AND other_club_name IS NULL) OR (club_id IS NULL AND other_club_name IS NOT NULL)`
- `UNIQUE (swimmer_id, club_id) WHERE club_id IS NOT NULL` — prevents duplicate known-club assignments per swimmer

RLS is enabled. Policies TBD.

**API behaviour:** When a swimmer's clubs are updated via `PATCH /swimmers/:id`, the full set is replaced atomically — all existing `swimmer_clubs` rows for that swimmer are deleted and the new set is inserted in the same transaction. There is no partial update.

---

### `league_registrations`

Records a swimmer's registration in a league for a given season. Withdrawn registrations are **never hard-deleted** — `withdrawn_at` is set to soft-delete while preserving the original `registered_on` date.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `swimmer_id` | `uuid` | no | — | FK → `swimmers.id` (cascade on delete) |
| `league` | `league` | no | — | Enum: `club`, `summer_league` |
| `season_start_year` | `integer` | no | — | Calendar year the season started. See season rules below. |
| `registered_on` | `date` | no | — | Date of first registration. Preserved across withdrawals and re-registrations. |
| `withdrawn_at` | `timestamptz` | yes | — | Null = active. Set to soft-withdraw a registration. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Updated automatically on any change |

RLS is enabled. Policies TBD.

Constraints:
- `UNIQUE (swimmer_id, league, season_start_year)` — one row per swimmer per league per season

**Season year rules** (computed by `currentSeasonStartYear()` in `packages/shared`):
- `summer_league`: `season_start_year` is always the calendar year.
- `club`: `season_start_year` is the calendar year the club season started. The season starts in `CLUB_SEASON_START_MONTH` (currently September — Jason needs to confirm). Registrations before that month in a given calendar year use the previous year.

**API behaviour:**
- `PUT /swimmers/:id/registrations/:league` — register for the current season. If a withdrawn row exists for that season, clears `withdrawn_at` and keeps the original `registered_on`. Idempotent if already active.
- `DELETE /swimmers/:id/registrations/:league` — withdraw from the current season (sets `withdrawn_at`). Returns 404 if not registered.
- `GET /swimmers/me` and `GET /swimmers/:id` include `currentLeagues`: an array of leagues with active registrations in the current season.

---

### `swimmer_claim_links`

Single-use, coach-generated tokens a parent opens to claim an unlinked swimmer into their household. ADR 038 Phase 3. Mirrors `household_invites` in semantics: 72-hour TTL, revocable, one-shot CAS accept. One live link per swimmer at a time, enforced by a partial unique index.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `swimmer_id` | `uuid` | no | — | FK → `swimmers.id` (restrict on delete). The unlinked swimmer this token claims. |
| `token_hash` | `text` | no | — | SHA-256 hex of the raw token. The raw token is embedded in the generated URL exactly once in the API response; only the hash is stored. If the coach loses the URL, they regenerate. |
| `created_by` | `uuid` | no | — | FK → `profiles.id` (restrict on delete). The coach who minted the token. Powers the "Coach <first name>" line on the public preview. |
| `expires_at` | `timestamptz` | no | `now() + interval '72 hours'` | Lifecycle expiry. Default is set at the DB level because column defaults cannot reference sibling columns. |
| `revoked_at` | `timestamptz` | yes | — | Set when the coach revokes the link, when a newer live link supersedes this one, or when `POST /coach/swimmers/:id/link` directly links the swimmer. |
| `accepted_at` | `timestamptz` | yes | — | Set by `POST /claim/:token/accept` under CAS. Mutually exclusive with `revoked_at`. |
| `accepted_by` | `uuid` | yes | — | FK → `profiles.id` (restrict on delete). The parent who accepted. Set iff `accepted_at` is set. |
| `accepted_into` | `uuid` | yes | — | FK → `households.id` (restrict on delete). The household the swimmer landed in. Set iff `accepted_at` is set. Kept here so audit queries don't need to re-join `household_members`. |
| `created_at` | `timestamptz` | no | `now()` | |

Constraints:
- `CHECK (swimmer_claim_links_not_both_revoked_and_accepted)` — a row cannot be simultaneously revoked and accepted.
- `CHECK (swimmer_claim_links_accepted_into_consistent)` — `(accepted_at IS NULL) = (accepted_into IS NULL)`.
- `UNIQUE INDEX swimmer_claim_links_one_live_per_swimmer ON (swimmer_id) WHERE revoked_at IS NULL AND accepted_at IS NULL` — enforces one live link per swimmer. Regenerating revokes the old row inside the same transaction as the insert.

RLS is enabled. Policies TBD.

**API behaviour** (ADR 038 Phase 3):
- `POST /coach/swimmers/:id/claim-link` — mints a fresh link. Revokes any live row first, then inserts. Returns `{ id, url, expiresAt, createdAt }`; the raw token is in the URL and only there.
- `GET /coach/swimmers/:id/claim-link` — returns the current live link metadata (id, expires-at, created-at). The raw token is never returned.
- `DELETE /coach/swimmers/:id/claim-link/:linkId` — sets `revoked_at = now()`.
- `GET /claim/:token` — public preview. Returns the lifecycle status plus (when pending) the swimmer first name, `YYYY-MM` birth, and the minting coach's first name.
- `POST /claim/:token/accept` — authenticated parent claims. Row-locks the swimmer, CAS-updates the link row, moves the swimmer into the caller's household, pairs a `coach_audit_log` and `household_audit_log` row inside the same transaction.
- `POST /coach/swimmers/:id/link` — revokes any live claim link for the swimmer as part of the link transaction, so a parent holding the old URL sees a clean "revoked" state at preview time.

---

## Booking configuration

### `lesson_locations`

Named pools (coach-managed) and household home pools. Named pools have `household_id = NULL`. Home pools belong to a specific household and are visible only to the coach (in per-household context) and that household's members.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `name` | `text` | no | — | e.g. "Egret Park" or "Home pool" |
| `address` | `text` | no | — | Street address |
| `city` | `text` | no | — | |
| `state` | `text` | no | `'CA'` | |
| `zip` | `text` | no | — | |
| `household_id` | `uuid` | yes | `NULL` | FK → `households.id` (cascade on delete). `NULL` = named pool; non-null = home pool. |
| `is_active` | `boolean` | no | `true` | Soft-delete. Inactive rows are kept for past-lesson address preservation. |
| `is_default` | `boolean` | no | `false` | Coach's default pool for new bookings. Only meaningful on named pools (`household_id IS NULL`); home pools always carry `false`. `/dashboard/book` and `/coach/book` sort the default to the top of the picker and preselect it. |
| `is_default_home_pool` | `boolean` | no | `false` | ADR 040. One active home pool per household can be the family's default; booking resolver preselects it over the shared top-priority pool. CHECK requires `household_id IS NOT NULL` when true. Partial unique index on `(household_id)` filtered to `is_default_home_pool AND is_active`. |
| `priority` | `integer` | no | `999` | Named-pool display + resolver order (migration 0109; supersedes `sort_order` for named pools). Home pools carry the sentinel. |
| `approval_status` | `pool_approval_status` | no | `'approved'` | ADR 044 enum `('approved', 'pending', 'rejected')`. Coach-created rows are `'approved'`; every new parent-added row is `'pending'` until the coach approves it. When a parent edits the address, an approved row stays `'approved'` only within the max family-pool drive; beyond the limit, or when Google is unreachable, it goes back to `'pending'`. A pending or rejected row lands `'pending'`. Coach rejects flip to `'rejected'` with `approval_reason` set. CHECK requires `approval_status = 'approved' OR household_id IS NOT NULL` (shared pools are always approved). |
| `approval_reason` | `text` | yes | `NULL` | Coach's reason, shown to the family verbatim on rejection. CHECK requires this is `NULL` unless `approval_status <> 'approved'`. |
| `drive_time_failed_at` | `timestamptz` | yes | `NULL` | ADR 044. Set when the last Google Routes compute for this pool failed (no key, non-2xx, timeout, no route). Clears when a successful recompute lands. Surfaces as a retry chip in the UI. |
| `drive_time_failed_reason` | `text` | yes | `NULL` | Short failure summary (`'timeout'`, `'non_2xx'`, etc. + truncated detail). Never carries the API key or raw response body. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated. |

RLS is enabled. Policies TBD.

**Constraints:** a partial unique index `lesson_locations_one_default_named` on `(is_default)` filtered to `WHERE is_default = true AND household_id IS NULL` enforces at most one default across named pools. The coach's PATCH on `/coach/locations/:id` clears every other named pool's `is_default` inside the same transaction as the set, so the index never sees two true rows mid-write.

**Home pool lifecycle:** `PUT /households/mine/home-pool` inserts a new row and sets `is_active = false` on the prior row (never updates in place). This preserves past lesson addresses when a household changes their pool.

**Seed rows:** Egret Park (45 Ovation, Irvine CA 92620), Swallows Park (60 Lawnwood, Irvine CA 92620, `is_default = true`), The Commons Park (46 Passage, Irvine CA 92603).

---

### `availability_config`

Single-row table. Jason's lesson schedule parameters.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `lesson_days` | `integer[]` | no | `{1,2,3,5}` | ISO weekday numbers (1=Mon … 5=Fri) on which lessons are scheduled. |
| `school_year_start_time` | `time` | no | — | Lesson window start during the school year. |
| `school_year_end_time` | `time` | no | — | Lesson window end during the school year. |
| `summer_morning_start_time` | `time` | no | — | Summer morning window start. |
| `summer_morning_end_time` | `time` | no | — | Summer morning window end. Must be ≤ 15:00. |
| `summer_evening_start_time` | `time` | no | — | Summer evening window start. Must be ≥ 19:00. |
| `summer_evening_end_time` | `time` | no | — | Summer evening window end. |
| `max_daily_lesson_minutes` | `integer` | no | `240` | Total lesson minutes Jason will teach per day. |
| `booking_min_advance_hours` | `integer` | no | `16` | Minimum hours in advance a parent can book a lesson. Range 0–168 (one week). Coach bookings bypass this rule. Editable at `/coach/availability`; changes affect new bookings only (existing pending/approved lessons keep their stored `expires_at`). Updates write a `coach_audit_log` row with the previous and new value in the same transaction. |
| `booking_max_advance_weeks` | `integer` | no | `10` | Maximum weeks in advance a lesson can be booked. |
| `max_family_pool_drive_minutes` | `integer` | no | `30` | ADR 044 knob. Applies to address edits only: an approved home pool whose new address is within this Google drive of a shared pool stays approved; beyond it goes back to `'pending'`. New parent-added pools always start `'pending'`. CHECK `>= 0`. |
| `drive_time_buffer_minutes` | `integer` | no | `10` | ADR 044 knob. Added to `pool_drive_times.minutes` for `source='google'` rows at slot-engine read time. `'manual'` rows are used as entered. Changing the buffer is immediate (no recompute needed). CHECK `>= 0`. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated. |

RLS is enabled. Policies TBD.

---

### `availability_seasons`

Season windows that override the default availability config for a date range.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `name` | `text` | no | — | |
| `start_date` | `date` | no | — | Unique. No two seasons may start on the same day. |
| `end_date` | `date` | no | — | Must be ≥ `start_date` (CHECK constraint). |
| `teaches_days` | `integer[]` | no | — | ISO weekday numbers (1=Mon … 7=Sun). Non-empty subset validated at the API layer. |
| `weekday_start_time` | `time` | yes | `NULL` | Lesson window start for weekday lessons. `NULL` when no weekdays are taught. |
| `weekday_end_time` | `time` | yes | `NULL` | Lesson window end for weekday lessons. Must be > `weekday_start_time` when both are set (CHECK constraint). |
| `weekend_start_time` | `time` | yes | `NULL` | Lesson window start for weekend lessons. `NULL` when no weekends are taught. |
| `weekend_end_time` | `time` | yes | `NULL` | Lesson window end for weekend lessons. Must be > `weekend_start_time` when both are set (CHECK constraint). |
| `starts_at_dst` | `boolean` | no | `false` | When true, "copy to next year" uses the next year's DST start date instead of a naive +1 year. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated. |

RLS is enabled. Policies TBD.

---

### `season_summer_end_dates`

Per-year summer end dates (ISL Championships vary each year).

| Column | Type | Nullable | Notes |
|---|---|---|---|
| `year` | `integer` | no | Primary key. Calendar year (e.g. 2025). |
| `end_date` | `date` | no | Last day of summer for that year. Slot calculator falls back to August 31 if no row exists for a given year. |
| `created_at` | `timestamptz` | no | `now()` |

RLS is enabled. Policies TBD.

---

### `blocked_times`

Time ranges during which Jason is unavailable (holidays, Calendly bookings, etc.).

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `starts_at` | `timestamptz` | no | — | |
| `ends_at` | `timestamptz` | no | — | Must be > `starts_at` (CHECK constraint). |
| `note` | `text` | yes | — | Optional label (e.g. "holiday", "Calendly booking"). |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated. |

RLS is enabled. Policies TBD.

---

### `pool_closures`

Day-level closures for a named pool across a date range (e.g. "Egret Park closed Dec 21 to Dec 28 for maintenance"). Blocks new bookings at that pool on those dates for parents and the coach; existing lessons inside a closure stay booked and the coach reschedules them himself.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `location_id` | `uuid` | no | — | FK → `lesson_locations.id` (cascade on delete). Home pools (rows with a non-null `household_id`) are rejected at the API layer; closures are a named-pool concept. |
| `start_date` | `date` | no | — | Inclusive LA calendar start of the closure. |
| `end_date` | `date` | no | — | Inclusive LA calendar end. CHECK `end_date >= start_date`. |
| `note` | `text` | yes | — | Optional label (e.g. "Pool maintenance"). CHECK `char_length(note) <= 500`. Shown to parents on the booking calendar when set. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated. |

Index: `pool_closures_location_dates_idx` on `(location_id, start_date, end_date)` for the slot-engine lookup that spans every closure for a pool across the booking window.

RLS is enabled. Policies TBD.

---

### `pool_drive_times`

Per-pair drive times between active pools (ADR 044). Replaces `travel_buffer_overrides` (dropped in migration 0115; existing rows were carried forward with `source = 'manual'`). Same-pool duration is always 0 (computed, not stored). Missing pairs fall back to a 30-minute default at slot-engine read time.

| Column | Type | Nullable | Notes |
|---|---|---|---|
| `from_location_id` | `uuid` | no | PK component; FK → `lesson_locations.id` (cascade on delete). Any active pool (shared or home). |
| `to_location_id` | `uuid` | no | PK component; FK → `lesson_locations.id` (cascade on delete). Any active pool. |
| `minutes` | `integer` | no | Raw duration. `google` rows store Google Routes' minutes as returned; the slot engine adds `availability_config.drive_time_buffer_minutes` at read time. `manual` rows are used as entered. |
| `source` | `drive_time_source` | no | Enum `('google', 'manual')`. Missing rows surface as source `'default'` at the API layer (never stored). |
| `computed_at` | `timestamptz` | no | `now()` on insert; refreshed on upsert for `source='google'` rows. `source='manual'` rows keep their original timestamp. |

Constraints: composite PK `(from_location_id, to_location_id)`, CHECK `from_location_id <> to_location_id`, CHECK `minutes >= 0`.

RLS is enabled. Policies TBD.

**Preservation rule:** the recalculate flow (`POST /coach/drive-times/recalculate`) never overwrites `source='manual'` rows. At Google call time it skips any pair with a manual row (so the API isn't billed for a result that would be thrown away) and `persistSuccessfulCells` filters manual pairs out of the upsert as belt-and-suspenders.

---

### `lessons`

One row per lesson booking request.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `household_id` | `uuid` | no | — | FK → `households.id` (restrict on delete) |
| `location_id` | `uuid` | no | — | FK → `lesson_locations.id` (restrict on delete) |
| `starts_at` | `timestamptz` | no | — | Stored in UTC; displayed in America/Los_Angeles |
| `duration_minutes` | `integer` | no | — | CHECK IN (30, 45, 60) |
| `type` | `lesson_type` | no | — | Enum: `private` (1 swimmer), `family` (2–4 swimmers) |
| `status` | `lesson_status` | no | `'pending'` | Enum: `pending`, `approved`, `declined`, `expired`, `canceled`, `no_show`, `completed` |
| `requested_by` | `uuid` | no | — | FK → `profiles.id`. Profile that submitted the booking. |
| `approved_at` | `timestamptz` | yes | — | Set on approval. Null for pending/declined/etc. |
| `approved_by` | `uuid` | yes | — | FK → `profiles.id`. Null = system auto-approval. |
| `declined_at` | `timestamptz` | yes | — | |
| `declined_by` | `uuid` | yes | — | FK → `profiles.id` |
| `decline_reason` | `text` | yes | — | Optional coach note on decline |
| `canceled_at` | `timestamptz` | yes | — | |
| `canceled_by` | `uuid` | yes | — | FK → `profiles.id` |
| `no_show_at` | `timestamptz` | yes | — | |
| `no_show_by` | `uuid` | yes | — | FK → `profiles.id` |
| `completed_at` | `timestamptz` | yes | — | Set by cron auto-complete or coach manual action |
| `expires_at` | `timestamptz` | yes | — | `starts_at − 16 h`; null for auto-approved lessons |
| `moved_at` | `timestamptz` | yes | — | Set when the coach reschedules the lesson. Null for lessons that have never been moved. |
| `previous_starts_at` | `timestamptz` | yes | — | The original `starts_at` value before the most recent coach-initiated reschedule. Null when `moved_at` is null. |
| `google_calendar_event_id` | `text` | yes | — | Event id in the coach's dedicated calendar. Written on sync success; cleared on cancel/decline/disconnect. Populated by the Google Calendar sync feature (ADR 027). |
| `calendar_sync_status` | `text` | no | `'not_synced'` | CHECK IN ('not_synced', 'synced', 'sync_failed') |
| `calendar_sync_error` | `text` | yes | — | Last sync error message |
| `calendar_sync_attempts` | `integer` | no | `0` | Incremented on every attempt (success or failure). |
| `calendar_sequence` | `integer` | no | `0` | **Next** `.ics` `SEQUENCE:` value to issue for this lesson, per RFC 5545. Snapshot into `lesson_email_outbox.ics_sequence` and then incremented inside the same lesson transaction. First `REQUEST` ships `SEQUENCE:0`. See ADR 028. |
| `calendar_invite_sent_at` | `timestamptz` | yes | — | Set to `now()` the first time an outbox row with `ics_method='REQUEST'` is written. Lets the cancel/decline/expire paths decide whether a `METHOD:CANCEL` `.ics` is required (prior invite went out) or no `.ics` (never confirmed). Never cleared. |
| `batch_id` | `uuid` | yes | — | FK → `booking_batches.id` (`ON DELETE RESTRICT`). Non-null when this lesson was written through `POST /lessons/batch`; null for single-lesson parent bookings and all coach bookings. Immutable after insert in v1. Added in migration 0055. See ADR 030. |
| `anonymized_at` | `timestamptz` | yes | — | Added in migration 0067 for the account-deletion flow (ADR 034). Phase 1 adds the column only; Phase 2 is the only writer. When a household is deleted, past-lesson rows have their identity columns nulled and this timestamp set so Jason's teaching history survives without any family identity on the row. |
| `location_snapshot` | `text` | yes | — | Added in migration 0067 for the account-deletion flow (ADR 034). Written at anonymization time with a coarse location label ("Home pool" or the named-pool name) so Jason can still read the row after `location_id` is nulled. |
| `swimmer_count` | `integer` | yes | — | Added in migration 0067 for the account-deletion flow (ADR 034). Written at anonymization time so Jason can tell a 1-on-1 from a sibling lesson after `lesson_swimmers` rows cascade away with the swimmers. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated |

RLS is enabled. Policies TBD.

**Status transitions:**
- `pending` → `approved` (coach approves or system auto-approves)
- `pending` → `declined` (coach declines)
- `pending` → `expired` (cron tick fires after `expires_at`; lazy expiry on read)
- `approved` → `completed` (cron tick fires after lesson end time)
- `approved` or `pending` → `canceled`
- `approved` → `no_show`

**Slot-blocking:** Only `pending` and `approved` lessons block slots in `computeAvailableSlots`. All other statuses are excluded.

**Approval gate:** See ADR 021. A household auto-approves at a given location once they have at least one prior `approved` or `completed` lesson there.

---

### `lesson_swimmers`

Junction table linking a lesson to the swimmers participating in it. One row per (lesson, swimmer) pair.

| Column | Type | Nullable | Notes |
|---|---|---|---|
| `lesson_id` | `uuid` | no | PK component; FK → `lessons.id` (cascade on delete) |
| `swimmer_id` | `uuid` | no | PK component; FK → `swimmers.id` (restrict on delete) |

Constraints: composite PK `(lesson_id, swimmer_id)`.

RLS is enabled. Policies TBD.

**Notes:** Swimmers are restricted (not cascaded) on delete so that archiving a swimmer does not silently erase lesson history. A swimmer with past lessons cannot be hard-deleted.

---

### `account_deletion_jobs`

Retry state for the post-commit external cleanup after an account is deleted. See ADR 034 and `docs/plans/account-deletion.md`. One row per deletion invocation. Added in migration 0067 (Phase 1 schema prep); the deletion engine writes rows starting in Phase 2, the Phase 3 retry drain reads them, and the `anonymized_lesson_ids` column added in migration 0070 lets the drain walk the right set of lessons on replay.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `profile_id` | `uuid` | yes | — | The scrubbed profile this job cleans up after. No FK — kept for log correlation only. |
| `auth_user_id` | `uuid` | no | — | The Supabase Auth user to hard-delete. No FK — the row goes away on success. |
| `scope` | `text` | no | — | CHECK IN (`'solo'`, `'leave'`). Matches the two cases in ADR 034. |
| `status` | `text` | no | `'pending'` | CHECK IN (`'pending'`, `'running'`, `'completed'`, `'failed'`). |
| `attempts` | `integer` | no | `0` | Incremented on every **real-error** retry tick via `sql\`attempts + 1\`` so overlapping ticks can't overwrite each other's counter. A "paused" tick (calendar step waiting on Jason's disconnected Google integration) deliberately does NOT increment; see the `next_attempt_at` note below. Terminal `'failed'` when this reaches `ACCOUNT_DELETION_MAX_ATTEMPTS` (11 — one more than the email outbox budget because the deletion drain depends on two services whose outages can last longer than Resend's). |
| `anonymized_lesson_ids` | `uuid[]` | no | `'{}'::uuid[]` | Added in migration 0070 (Phase 3). The set of lessons the deletion anonymized. Captured at deletion time because `anonymizeHouseholdLessons` nulls every tie back to the household — the retry drain has no other way to re-derive which Google events to patch (past) vs delete (future) on a replay. Empty for `scope='leave'` and for solo deletions whose household owned no lessons. |
| `next_attempt_at` | `timestamptz` | yes | — | Added in migration 0071 (Phase 3 follow-up). Earliest time the retry drain is allowed to re-pick this row. Null means "immediately eligible" (fresh row before the route's post-commit fan-out has written, or a pre-migration row). The drain writes this on every pass: an exponential backoff on real-error ticks (5 min, 10, 20, 40, 80, 160, 320, then capped at 6 h — sum across 10 inter-attempt gaps is ≈28.6 h, well over a day before the attempts budget exhausts), a short 5-minute recheck window on paused ticks (so a Jason-reconnected window is picked up on the very next tick without burning the budget), and `null` on `'completed'` / `'failed'` terminal writes. |
| `last_error` | `text` | yes | — | Short structural summary of the most recent non-success. Three shapes: `"auth_delete_failed:AuthApiError:user_not_found:404"` for real admin-API failures, `"calendar_sync_failed:…"` for thrown calendar errors, and the literal `"paused:integration_needs_reconnect"` when the calendar step is blocked on a disconnected Google integration and no other error occurred. No PII — never carries the raw Supabase `.message` or any Google error body, since both can echo the user's email or swimmer first names. |
| `completed_at` | `timestamptz` | yes | — | Set when status moves to `'completed'`. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated; also the retry drain's ordering key. |

Indexes:
- `account_deletion_jobs_pending_idx` — partial index on `(updated_at)` where `status = 'pending'`, for the retry drain's scan.

RLS is enabled. Policies TBD (open follow-up per `docs/plans/account-deletion.md`).

**Notes:** The DB-side deletion runs inside the request transaction; this table only tracks the Supabase Auth hard-delete and the per-lesson Google Calendar sync, which run as post-commit tasks and may fail transiently. Terminal `'failed'` logs at `error` level — no coach notification — because Jason can't fix a Supabase or Google outage from the alerts page.

---

## Payments

ADR 036. Every per-household balance movement — top-ups, package purchases, lesson charges, refunds, cash-outs — lands as one or more immutable rows on `household_balance_ledger`. The balance is the SUM of `amount_cents`; there is no cached balance column. `stripe_events` dedupes webhook deliveries. `cash_refund_jobs` drives the post-commit refund drain when a cash-out hands money back to the card.

### `household_balance_ledger`

Append-only ledger. A per-row trigger rejects every `UPDATE` and `DELETE` (migration 0075). Migration 0079 opens a narrow exception: identity columns (`household_id`, `actor_id`) can be nulled on the account-deletion anonymization path; every other column change still throws. Writes always pair with a `household_audit_log` row inside the same `db.transaction()` — see CLAUDE.md. Added in migration 0074 (ADR 036 Phase 1).

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `household_id` | `uuid` | yes | — | FK → `households.id`. Nullable so the solo account-deletion path can strip identity while preserving the row for tax retention. |
| `entry_type` | `balance_entry_type` | no | — | Enum. See below. |
| `amount_cents` | `integer` | no | — | Signed. Credits are positive (`card_topup`, `package_purchase`, `package_bonus`, `refund_to_balance`), lesson charges are negative, `free_lesson` is exactly `0`, `coach_adjustment` is anything non-zero, `cash_refund` and `balance_writeoff` (cash-out engine) are negative. Enforced by `balance_ledger_amount_sign_valid`. |
| `lesson_id` | `uuid` | yes | — | FK → `lessons.id`. Only set when `entry_type IN ('lesson_charge', 'refund_to_balance', 'free_lesson')`. |
| `stripe_checkout_session_id` | `text` | yes | — | Only set when `entry_type IN ('card_topup', 'package_purchase', 'package_bonus')`, and (ADR 036 Phase 8 Part B) may be set on `cash_refund` when the refund maps back to a known payment. |
| `stripe_payment_intent_id` | `text` | yes | — | Convenience for Stripe-dashboard lookup; never the source of truth. |
| `refund_of_ledger_id` | `uuid` | yes | — | FK → `household_balance_ledger.id`. Set on `refund_to_balance` (points at the `lesson_charge` it reverses) and on `cash_refund` (points at the `card_topup` / `package_purchase` it's refunding). Partial `UNIQUE` on `refund_to_balance` rows so a single charge can be refunded at most once; `cash_refund` rows can share a target because one payment can be partially refunded across multiple cash-outs. |
| `actor_id` | `uuid` | yes | — | Who made the write (household member, coach, or webhook-agent system id). Nulled on anonymization. |
| `reason` | `text` | yes | — | Human-safe free text; only set on `coach_adjustment`. No PII. |
| `created_at` | `timestamptz` | no | `now()` | Ordering key for the history view. |

Indexes:
- `balance_ledger_household_created_idx` on `(household_id, created_at DESC, id DESC)` — paginates the history view.
- `balance_ledger_refund_lesson_uq` — partial UNIQUE on `(lesson_id)` where `entry_type = 'refund_to_balance'`, so a lesson is refunded at most once.
- `balance_ledger_refund_of_uq` — partial UNIQUE on `(refund_of_ledger_id)` where `entry_type = 'refund_to_balance'`, same invariant from the other side.

CHECK constraints:
- `balance_ledger_amount_sign_valid`, `balance_ledger_lesson_id_scope_valid`, `balance_ledger_stripe_session_scope_valid`, `balance_ledger_refund_of_scope_valid` — gate which columns may be set per `entry_type`.

RLS is enabled. Policies TBD.

### Enum: `balance_entry_type`

```
'card_topup', 'package_purchase', 'package_bonus',
'lesson_charge', 'refund_to_balance',
'coach_adjustment', 'free_lesson',
'cash_refund', 'balance_writeoff'
```

`cash_refund` and `balance_writeoff` were added in migration 0082 for the cash-out refund engine (ADR 036 Phase 8 Part B Stop 2). The parent-facing `/me/balance/history` endpoint maps every variant to a human-safe label via `packages/shared/src/lib/balanceDisplayType.ts`; the switch there is exhaustive, so a new variant without a new label is a typecheck error.

### `stripe_events`

Idempotency ledger for Stripe webhook deliveries (ADR 036 Phase 3). The webhook handler inserts `(stripe_event_id)` with `ON CONFLICT DO NOTHING` inside the same transaction as the business write (ledger + audit). If Stripe retries, the duplicate insert returns zero rows and the handler short-circuits with 200. Added in migration 0074.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `stripe_event_id` | `text` | no | — | Primary key. The `evt_…` id Stripe assigns. |
| `event_type` | `text` | no | — | `'checkout.session.completed'`, `'charge.refunded'`, etc. Stored for log correlation. |
| `household_id` | `uuid` | yes | — | FK → `households.id`. Soft link for forensics; nulled on account deletion. |
| `ledger_id` | `uuid` | yes | — | FK → `household_balance_ledger.id`. The row this event produced, if any. |
| `created_at` | `timestamptz` | no | `now()` | |

RLS is enabled.

### `cash_refund_jobs`

Drives the post-commit cash-refund drain (ADR 036 Phase 8 Part B Stop 2). When a cash-out splits a positive balance into refundable and write-off portions, each refundable slice writes one `cash_refund` ledger row **and** one `cash_refund_jobs` row inside the same transaction. The drain picks the job up after commit, calls Stripe with `idempotency_key`, and advances the row. Added in migration 0082; `needs_manual_reason`, `resolved_by`, and `resolution_note` added in migration 0083.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `ledger_id` | `uuid` | no | — | FK → `household_balance_ledger.id`, `UNIQUE`. The `cash_refund` ledger row this job settles. |
| `household_id` | `uuid` | yes | — | FK → `households.id`, `ON DELETE SET NULL`. Nullable so a needs-manual job can outlive the family and still be resolved off platform. |
| `stripe_payment_intent_id` | `text` | yes | — | The payment intent the drain refunds. Null is only valid alongside `status = 'needs_manual_handling'` (no refundable card payment to match). |
| `idempotency_key` | `uuid` | no | — | `UNIQUE`. Passed to Stripe so a retry after a network hiccup never double-refunds. |
| `amount_cents` | `integer` | no | — | Always positive (CHECK `amount_cents > 0`). The amount to return. |
| `status` | `cash_refund_job_status` | no | `'pending'` | See below. |
| `attempts` | `integer` | no | `0` | Incremented via `attempts + 1` on every real-error retry, like `account_deletion_jobs`. |
| `claimed_until` | `timestamptz` | yes | — | Short-lived lease so concurrent cron ticks don't both claim the same row. |
| `next_attempt_at` | `timestamptz` | no | `now()` | Exponential backoff on errors; lead time of ~2 minutes on first write so the post-commit kick wins the race. |
| `last_error` | `text` | yes | — | Short structural summary; no raw Stripe message to avoid PII. |
| `last_attempt_at` | `timestamptz` | yes | — | |
| `stripe_refund_id` | `text` | yes | — | Set on `'succeeded'`. |
| `succeeded_at` | `timestamptz` | yes | — | Set on `'succeeded'`. CHECK `succeeded_requires_timestamp` enforces this pairing. |
| `needs_manual_reason` | `text` | yes | — | Short code (`'no_refundable_card_payment'`, `'exhausted'`). Only set when `status = 'needs_manual_handling'`. |
| `resolved_by` | `uuid` | yes | — | FK → `profiles.id`, `ON DELETE SET NULL`. Jason's profile id when he marks a needs-manual row as settled. |
| `resolution_note` | `text` | yes | — | Jason's free-text note; the UI placeholder nudges him not to include PII. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | |

Note: this is not append-only. The whole point of the table is that rows progress through statuses as the drain works them. See the schema file for a one-line comment pointing readers at the drain service instead of expecting an `updated_at`-is-forbidden invariant.

Indexes:
- `cash_refund_jobs_drain_idx` — partial index on `(next_attempt_at)` where `status = 'pending'`, for the claim query.

RLS is enabled.

### Enum: `cash_refund_job_status`

```
'pending', 'succeeded', 'needs_manual_handling'
```

Added in migration 0082.

### `user_policy_acceptances`

Append-only acceptance trail for the three public policies (Terms, Privacy, Payments & Refund). One row per `(user, policy, version)` acceptance — signup writes three (one per slug); a later re-accept on the `/policy-updated` interstitial writes one or more. Added in migration 0084 (ADR 036 Phase 8 Part B Stop 3). The append-only trigger allows exactly one post-insert mutation: nulling `user_id` on account deletion.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `user_id` | `uuid` | yes | — | FK → `profiles.id`, `ON DELETE SET NULL`. Nulled on account deletion; the row stays for audit. |
| `policy_slug` | `text` | no | — | CHECK IN (`'terms'`, `'privacy'`, `'payments_refund'`). |
| `version` | `text` | no | — | The version string the user accepted (matches `TERMS_VERSION` / `PRIVACY_VERSION` / `PAYMENTS_REFUND_VERSION` at acceptance time). |
| `accepted_at` | `timestamptz` | no | `now()` | |
| `source` | `text` | no | — | CHECK IN (`'signup'`, `'reaccept_prompt'`). |
| `created_at` | `timestamptz` | no | `now()` | Equal to `accepted_at` at write; kept separately to match the shape every other table uses. |

Indexes:
- `user_policy_acceptances_user_policy_accepted_at_idx` on `(user_id, policy_slug, accepted_at DESC NULLS LAST)` — serves the "latest acceptance per slug" lookup the `requireCurrentPolicyAcceptance` middleware runs on gated writes.

There is no `updated_at` by design: the table is append-only (except the deletion-anonymization carve-out) and the trigger would reject every write to it anyway.

RLS is enabled.

---

## Skills catalog

Reference data for the swimmer skills rubric. Loaded via `pnpm db:sync-catalog` (idempotent upsert, never auto-runs). See `docs/reference/skill-rubric.md` for the source rubric and `apps/api/src/db/reference/skillsCatalog.ts` for the typed catalog.

### `skill_categories`

One row per rubric section (e.g. "Freestyle", "Backstroke"). Eight categories in the initial catalog.

| Column | Type | Nullable | Notes |
|---|---|---|---|
| `id` | `uuid` | no | Primary key |
| `slug` | `text` | no | Unique; permanent identifier |
| `name` | `text` | no | Display name |
| `sort_order` | `integer` | no | Category display order |
| `created_at` | `timestamptz` | no | `now()` |
| `updated_at` | `timestamptz` | no | Auto-updated |

RLS enabled. Policies TBD.

---

### `skills`

One row per skill. Slugs are permanent — never change a slug once it ships to production. Removed skills are soft-deleted via `archived_at`.

| Column | Type | Nullable | Notes |
|---|---|---|---|
| `id` | `uuid` | no | Primary key |
| `slug` | `text` | no | Unique; permanent identifier |
| `category_id` | `uuid` | no | FK → `skill_categories.id` (restrict on delete) |
| `name` | `text` | no | Display name |
| `type` | `skill_type` | no | Enum: `rubric`, `measured`, `score`, `composite`, `rollup` |
| `unit` | `text` | yes | e.g. `kicks/min`, `strokes/25`, `s`, `ft` |
| `stroke` | `stroke` | yes | Enum: `free`, `back`, `breast`, `fly`. Set on per-stroke skills |
| `applies_to` | `text[]` | yes | List of strokes when a skill covers a fixed set (e.g. body rotation = `{free,back}`) |
| `parent_skill_id` | `uuid` | yes | FK → `skills.id` (restrict). Set on start components whose parent is a `composite` skill |
| `sort_order` | `integer` | no | Display order within category |
| `archived_at` | `timestamptz` | yes | Null = active. Set when a skill is removed from the catalog |
| `fault_tags` | `text[]` | yes | Common coaching faults for this skill; empty at initial migration, filled in a follow-up |
| `rated_per_side` | `boolean` | no | `true` when ratings for this skill record left/right side (e.g. freestyle bilateral breathing). Default `false`. |
| `not_legal_allowed` | `boolean` | no | When `true`, ratings for this skill may have `not_legal = true`. True for start components, turns, breakouts, and stroke kicks. The API rejects `not_legal = true` on any other skill. Default `false`. |
| `created_at` | `timestamptz` | no | `now()` |
| `updated_at` | `timestamptz` | no | Auto-updated |

**`stroke` vs `applies_to`:** use `stroke` for a skill that exists once per stroke (e.g. freestyle catch). Use `applies_to` for a skill that applies to a fixed named list of strokes as a single entry (e.g. body rotation, push-off).

RLS enabled. Policies TBD.

---

### `skill_level_descriptors`

Up to five rows per skill, one per rating level (1–5). Missing rows mean the descriptor hasn't been written yet; the generic `rating_scale_levels` fallback applies.

| Column | Type | Nullable | Notes |
|---|---|---|---|
| `skill_id` | `uuid` | no | PK component; FK → `skills.id` (cascade on delete) |
| `level` | `integer` | no | PK component; 1–5 (enforced by CHECK constraint) |
| `text` | `text` | no | Descriptor text for that level |
| `created_at` | `timestamptz` | no | `now()` |
| `updated_at` | `timestamptz` | no | Auto-updated |

RLS enabled. Policies TBD.

---

### `skill_dependencies`

Directed edges from a skill to the skills it builds on (the "Builds on" columns in the rubric). The dependency graph must be acyclic; `pnpm db:sync-catalog` validates this before writing.

| Column | Type | Nullable | Notes |
|---|---|---|---|
| `skill_id` | `uuid` | no | PK component; FK → `skills.id` (cascade on delete) |
| `depends_on_skill_id` | `uuid` | no | PK component; FK → `skills.id` (cascade on delete) |
| `created_at` | `timestamptz` | no | `now()` |

Constraints: composite PK `(skill_id, depends_on_skill_id)`, CHECK `skill_id <> depends_on_skill_id`.

RLS enabled. Policies TBD.

---

### `rating_scale_levels`

The generic 1–5 rating scale that applies to any skill without its own level descriptors.

| Column | Type | Nullable | Notes |
|---|---|---|---|
| `level` | `integer` | no | Primary key; 1–5 |
| `label` | `text` | no | e.g. `Emerging`, `Mastery` |
| `meaning` | `text` | no | Generic description for that level |
| `created_at` | `timestamptz` | no | `now()` |
| `updated_at` | `timestamptz` | no | Auto-updated |

RLS enabled. Policies TBD.

---

## Evaluations

### `evaluation_sessions`

One row per observation sitting. A session groups all ratings a coach makes for one swimmer in one category on one day.

| Column | Type | Nullable | Notes |
|---|---|---|---|
| `id` | `uuid` | no | Primary key |
| `swimmer_id` | `uuid` | no | FK → `swimmers.id` (restrict on delete) |
| `coach_id` | `uuid` | no | FK → `profiles.id` (restrict on delete) |
| `category_id` | `uuid` | no | FK → `skill_categories.id` (restrict on delete) |
| `session_date` | `date` | no | Date of observation |
| `context` | `evaluation_context` | no | Enum: `drill`, `practice`, `race` |
| `coaching_priority` | `text` | yes | Freeform text — what the coach typed. The dependency-map suggestion is shown as hint text in the UI but the stored value is always what the coach typed. Null when the coach had nothing new to say. |
| `screen_slug` | `text` | no | One of the nine evaluation screen slugs |
| `breathing_pattern` | `text` | yes | Required for freestyle/butterfly at finalize time |
| `edited_at` | `timestamptz` | yes | Set to `now()` by the PATCH endpoint whenever any editable session field actually changes, or whenever a rating correction is written against this session. Drives the "Edited" badge in the coach UI. Null for sessions that have never been edited. See ADR 032. |
| `created_at` | `timestamptz` | no | `now()` |
| `updated_at` | `timestamptz` | no | Auto-updated |

Constraints:
- `CHECK (coaching_priority_not_blank)` — `coaching_priority IS NULL OR coaching_priority <> ''`
- `CHECK (screen_slug_valid)` — one of the nine screen slugs
- `CHECK (breathing_pattern_valid)` — null or a valid enum value
- `evaluation_sessions_immutable_columns` BEFORE UPDATE trigger — raises if `swimmer_id`, `coach_id`, `screen_slug`, `category_id`, `id`, or `created_at` changes

Session metadata is editable in place for `session_date`, `context`, `coaching_priority`, and `breathing_pattern`. The identity columns above are locked by the immutable-columns trigger. Every metadata edit writes a `household_audit_log` row inside the same transaction recording the previous and new value for each changed field. See ADR 032, which amends ADR 022's "immutable after creation" rule.

RLS enabled. Policies TBD.

---

### `evaluation_drafts`

One row per in-progress evaluation. Holds one draft per (coach, swimmer, screen) — upserted on save, deleted when finalized. When a coach finalizes, the draft creates an `evaluation_sessions` row plus `skill_ratings` rows atomically; the draft row is deleted inside the same transaction.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `swimmer_id` | `uuid` | no | — | FK → `swimmers.id` (restrict on delete) |
| `coach_id` | `uuid` | no | — | FK → `profiles.id` (restrict on delete) |
| `screen_slug` | `text` | no | — | One of the nine evaluation screen slugs |
| `session_date` | `date` | yes | — | Nullable until the coach fills it in |
| `context` | `evaluation_context` | yes | — | `drill`, `practice`, or `race`; nullable until filled in |
| `coaching_priority` | `text` | yes | — | Freeform text; nullable until filled in |
| `breathing_pattern` | `text` | yes | — | Required for freestyle/butterfly at finalize time |
| `payload` | `jsonb` | no | `'{}'` | `Record<skillId \| "skillId:side", DraftSkillPayload>` — per-skill grades, fault tags, capacity/measurement, and note matching the SkillDraft shape from the web form |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated on upsert |

Constraints:
- `UNIQUE (coach_id, swimmer_id, screen_slug)` — at most one draft per coach/swimmer/screen
- `CHECK (draft_screen_slug_valid)` — screen_slug must be one of the nine valid slugs
- `CHECK (draft_breathing_pattern_valid)` — breathing_pattern must be null or a valid enum value

RLS is enabled with no policies (deny-all by design; the API is the sole access path).

---

### `skill_ratings`

One row per skill observation. Append-only: after insert, only the three void fields (`voided_at`, `void_reason`, `void_by`) and the three supersede fields (`superseded_at`, `superseded_by`, `superseded_by_rating_id`) may change. Corrections live as new rows that point back to the predecessor via `supersedes_rating_id`; the predecessor's three supersede fields point forward to the correction. See ADR 022 (append-only) and ADR 032 (supersede chain).

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `session_id` | `uuid` | no | — | FK → `evaluation_sessions.id` (restrict on delete) |
| `swimmer_id` | `uuid` | no | — | FK → `swimmers.id` (restrict on delete) |
| `skill_id` | `uuid` | no | — | FK → `skills.id` (restrict on delete) |
| `coach_id` | `uuid` | no | — | FK → `profiles.id` (restrict on delete) |
| `grade` | `integer` | yes | — | 1–5; null when `no_concept = true`. Not legal ratings still carry a phantom grade. |
| `not_legal` | `boolean` | no | `false` | When true, rating counts as 0 in averages and is always treated as low by the dependency map. |
| `no_concept` | `boolean` | no | `false` | When true, `grade` is null; excluded from averages and denominator. Always treated as low by the dependency map. |
| `side` | `rating_side` | yes | — | Enum: `left`, `right`. Set only when `skills.rated_per_side = true` (enforced in E-3). |
| `capacity_value` | `numeric` | yes | — | e.g. distance in yards or number of reps |
| `capacity_unit` | `capacity_unit` | yes | — | Enum: `yards`, `reps`. Present iff `capacity_value` is present. |
| `measurement_value` | `numeric` | yes | — | e.g. tempo in cycles/min, stroke count, time in seconds, kicks/min |
| `measurement_unit` | `measurement_unit` | yes | — | Enum: `stroke_cycles_per_minute`, `stroke_count`, `seconds`, `feet`, `kicks_per_minute`. Present iff `measurement_value` is present. |
| `golf_score_category` | `text` | yes | — | Pass 2c: `push_off_in_water`, `deck_dive`, or `block_dive`. Set only on score-type skills (golf score); records which start was used so the chart can bucket points. |
| `time_seconds` | `numeric(6,2)` | yes | — | Pass 2c: half of a golf-score pair. Non-negative. Present iff `stroke_count_value` is present and `golf_score_category` is set. |
| `stroke_count_value` | `integer` | yes | — | Pass 2c: other half of the golf-score pair. Non-negative. Present iff `time_seconds` is present. The derived golf score the chart plots is `time_seconds + stroke_count_value` (lower is better). |
| `note` | `text` | yes | — | Optional coach note |
| `voided_at` | `timestamptz` | yes | — | Set when voided. All three void fields must be set together. |
| `void_reason` | `text` | yes | — | Required when voiding. |
| `void_by` | `uuid` | yes | — | FK → `profiles.id` (restrict on delete). Coach who applied the void. |
| `superseded_at` | `timestamptz` | yes | — | Set on the predecessor row when a correction is written. Mirror of `voided_at`. All three supersede fields must be set together. |
| `superseded_by` | `uuid` | yes | — | FK → `profiles.id` (restrict on delete). Coach who wrote the correction. |
| `superseded_by_rating_id` | `uuid` | yes | — | FK → `skill_ratings.id` (restrict on delete). Forward link to the correction row. |
| `supersedes_rating_id` | `uuid` | yes | — | FK → `skill_ratings.id` (restrict on delete). Set on the correction row only; the backward link to the predecessor. Null on originals. |
| `rated_at` | `timestamptz` | no | — | When the coach observed the skill (may precede row insert time). A correction row inherits its predecessor's `rated_at` so observation time is preserved; correction time lives on `created_at` and in the audit log. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Reflects the timestamp of a void or supersede if applied; no other update path exists at the API layer. |

Constraints:
- `CHECK (grade_xor_no_concept)` — `(no_concept=false AND grade IS NOT NULL AND grade BETWEEN 1 AND 5) OR (no_concept=true AND grade IS NULL)`
- `CHECK (capacity_value_and_unit_consistent)` — both set or both null
- `CHECK (measurement_value_and_unit_consistent)` — both set or both null
- `CHECK (golf_fields_together)` — `time_seconds` and `stroke_count_value` are both set or both null
- `CHECK (golf_fields_require_category)` — if `time_seconds` is set, `golf_score_category` must be set
- `CHECK (golf_fields_non_negative)` — both `time_seconds` and `stroke_count_value` are ≥ 0 when present
- `CHECK (void_fields_consistent)` — all three void fields set together or all null
- `CHECK (supersede_fields_consistent)` — all three supersede fields set together or all null
- `skill_ratings_append_only` trigger — permits writes to `voided_at`, `void_reason`, `void_by`, `superseded_at`, `superseded_by`, `superseded_by_rating_id`, and `updated_at`. Every other column is locked after insert.

**Exclusion rules (applied in all calculations):**

| State | Averages & rollups | Dependency map |
|---|---|---|
| Voided | Ignored entirely | Treated as null (not assessed) |
| Superseded | Ignored entirely (the correction row replaces it in `latestEffectiveRatings`) | Treated as null (not assessed) |
| Not legal | Counts as 0 | Always low |
| No concept | Excluded from denominator | Always low |
| Not assessed (no row) | Excluded | Chain stops there |

RLS enabled. Policies TBD.

---

### `rating_fault_tags`

Fault tags observed during a rating. Each tag must be in `skills.fault_tags` for the rated skill (validated in E-3).

| Column | Type | Nullable | Notes |
|---|---|---|---|
| `rating_id` | `uuid` | no | PK component; FK → `skill_ratings.id` (cascade on delete) |
| `fault_tag` | `text` | no | PK component |
| `created_at` | `timestamptz` | no | `now()` |

Constraints: composite PK `(rating_id, fault_tag)`.

RLS enabled. Policies TBD.

---

## Coach notes

### `coach_notes`

Free-text notes written by a coach about a swimmer. Notes may be standalone or attached to an evaluation session, a lesson, or a skill.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `swimmer_id` | `uuid` | no | — | FK → `swimmers.id` (restrict on delete) |
| `session_id` | `uuid` | yes | — | FK → `evaluation_sessions.id` (restrict on delete). Set when the note is tied to an evaluation session. |
| `lesson_id` | `uuid` | yes | — | FK → `lessons.id` (restrict on delete). Set when the note is tied to a lesson. |
| `skill_id` | `uuid` | yes | — | FK → `skills.id` (restrict on delete). Set when the note is tied to a specific skill. |
| `note_type` | `coach_note_type` | no | `'observation'` | Enum: `observation`, `correction`, `drill`, `recommendation` |
| `body` | `text` | no | — | Note text |
| `created_by` | `uuid` | no | — | FK → `profiles.id` (restrict on delete). Coach who wrote the note. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated |

Constraints:
- `CHECK (coach_notes_body_not_blank)` — `body <> ''`

Enum: `coach_note_type` = `observation` | `correction` | `drill` | `recommendation`

RLS is enabled.

---

## Meet times

### `meets`

One row per swim meet. Coach-created. Meets with at least one associated swim cannot be deleted. See ADR 039.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `name` | `text` | no | — | e.g. "Summer Champs" |
| `start_date` | `date` | no | — | First day of the meet (YYYY-MM-DD). Also the anchor date for standards age-group matching. |
| `end_date` | `date` | no | — | Last day of the meet. `CHECK (end_date >= start_date)`. For a one-day meet this equals `start_date`. |
| `course` | `course` | no | — | Enum: `scy`, `scm`, `lcm` |
| `standard_set_id` | `uuid` | no | — | FK → `standard_sets.id` (restrict on delete). The set used for chip rendering on results / entry screens. Defaults to the active `usa-swimming` set on create. Changing it on an existing meet re-renders chips without touching any `standard_cuts` rows or PBs. |
| `created_by` | `uuid` | no | — | FK → `profiles.id` (restrict on delete). Coach who created the meet. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated |

RLS is enabled. Policies TBD.

**API behaviour:**
- `GET /coach/meets` — list all meets ordered by `start_date`.
- `POST /coach/meets` — create a meet. Accepts `endDate` (optional, defaults to `startDate`) and `standardSetId` (optional, defaults to the active USA Swimming set).
- `GET /coach/meets/:id` — meet details including all swims for active swimmers, ordered by `swum_on` then event.
- `GET /coach/meets/:id/results` — per-swimmer result cards with level / cut chips rendered against the meet's standard set.
- `GET /coach/meets/:id/entries` + `PUT /coach/meets/:id/entries` — read / replace the roster of swimmers entered at this meet.
- `DELETE /coach/meets/:id` — delete a meet. Returns 422 `meet_has_swims` if any swims are recorded for it.

**Meet-day age for standards:** always the swimmer's age on `start_date`, not any mid-meet date. The shared `ageOnDate` helper in `packages/shared/src/lib/cuts.ts` is the single source of truth.

---

### `meet_entries`

Who is swimming at a meet. Powers the "X of Y entered" progress on the results page and the swimmer order on the enter-times screen. Optional per meet: an empty entries list for a meet means "every active swimmer is potentially entered." See ADR 039.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `meet_id` | `uuid` | no | — | FK → `meets.id` (cascade on delete). |
| `swimmer_id` | `uuid` | no | — | FK → `swimmers.id` (restrict on delete). |
| `created_by` | `uuid` | no | — | FK → `profiles.id` (restrict on delete). |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated |

Constraints: `UNIQUE (meet_id, swimmer_id)`. Indexed on `meet_id`.

RLS is enabled.

---

### `meet_swims`

One row per timed swim. Always carries a `meet_id` (ADR 0045 removed the practice-swim path; `swim_type` is hardcoded `'meet'` on every insert). Disqualified swims are kept in the table with `is_dq = true`; a DQ is allowed to have no time. DQ swims are excluded from personal bests and from standards matching. See ADR 039.

Times are stored as integer hundredths of a second (e.g. 6234 = 1:02.34). The `formatSwimTime` / `parseSwimTime` helpers in `packages/shared` convert between this integer and human-readable strings.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `swimmer_id` | `uuid` | no | — | FK → `swimmers.id` (restrict on delete) |
| `meet_id` | `uuid` | no | — | FK → `meets.id` (restrict on delete). |
| `swim_type` | `swim_type` | no | `meet` | Enum: `meet`, `practice`. API inserts `meet` only (ADR 0045); historical `practice` rows remain in the enum for read compatibility. |
| `event_distance` | `integer` | no | — | Distance in yards/meters (e.g. 50, 100, 200, 400) |
| `event_stroke` | `swim_stroke` | no | — | Enum: `free`, `back`, `breast`, `fly`, `im` |
| `course` | `course` | no | — | Enum: `scy`, `scm`, `lcm` |
| `swum_on` | `date` | no | — | Date the swim was performed. Must be `BETWEEN meets.start_date AND meets.end_date`. |
| `time_hundredths` | `integer` | yes | — | Elapsed time in hundredths of a second. Nullable only when `is_dq = true`. Table-level `CHECK (is_dq OR time_hundredths IS NOT NULL)`. |
| `is_dq` | `boolean` | no | `false` | True = disqualified. DQ swims are excluded from PBs and standards matching everywhere. UI renders `"DQ"` when the time is also null, `"DQ · 34.12"` when the coach entered a time first and then tapped DQ. |
| `created_by` | `uuid` | no | — | FK → `profiles.id` (restrict on delete). Coach who recorded the swim. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated |

RLS is enabled. Policies TBD.

**Valid events:** Not all distance/stroke combinations are legal. The `isValidEvent` helper in `packages/shared` enforces the catalog. For example, 50 IM is not a valid event.

**API behaviour:**
- `GET /coach/swimmers/:id/meet-swims` — all swims for a swimmer, plus personal bests (fastest `time_hundredths` per `event_distance` / `event_stroke` / `course` across non-DQ meet swims only).
- `POST /coach/swimmers/:id/meet-swims` — record a swim. Validates event, time string (optional when `isDq=true`), and that `swum_on` lies within the meet's date range.
- `PATCH /coach/swimmers/:id/meet-swims/:swimId` — update time, date, DQ flag, or event. At least one field required. Re-validates event, date, and time after merge.
- `DELETE /coach/swimmers/:id/meet-swims/:swimId` — delete a swim. Swim must belong to the given swimmer.

---

### Standards: `standard_sets`, `standard_set_levels`, `standard_set_age_groups`, `standard_cuts`, `standard_cuts_audit`

Multi-set model for time standards. One `standard_sets` row per published cut set, each with its own levels and age-group brackets. Replaces the single-set `motivational_standards` table. See ADR 039.

#### `standard_sets`

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `key` | `text` | no | — | Short slug (`usa-swimming`, `isl-standards`, `scs-8u`, `scs-championship`). |
| `name` | `text` | no | — | Human label for pickers and chips. |
| `kind` | `standard_set_kind` | no | — | Enum: `levels` (N ordered levels, e.g. B..AAAA) or `qualifying` (single cut per event, e.g. ISL Champs). Cut logic branches on this. |
| `valid_from` | `date` | no | — | First day the set applies. Lookup picks the row whose `[valid_from, valid_to]` contains the meet date. |
| `valid_to` | `date` | no | — | Last day the set applies. `CHECK (valid_to >= valid_from)`. |
| `created_by` | `uuid` | yes | — | FK → `profiles.id` (restrict on delete). |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated |

Constraints: `UNIQUE (key, valid_from)`. Lets a mid-period amendment land as an overlapping row (same key, later `valid_from`) that wins the lookup.

#### `standard_set_levels`

Levels within a set. For USA Swimming: `B, BB, A, AA, AAA, AAAA` with `display_order 1..6` (slowest → fastest). For a qualifying set: a single row like `ISL Champs` with `display_order 1`.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `standard_set_id` | `uuid` | no | — | FK → `standard_sets.id` (cascade on delete). |
| `name` | `text` | no | — | Short label. |
| `display_order` | `integer` | no | — | Rank within the set. Higher = faster. Cut logic sorts on this (no hard-coded tier names). |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated |

Constraints: `UNIQUE (standard_set_id, name)` and `UNIQUE (standard_set_id, display_order)`.

#### `standard_set_age_groups`

Age brackets within a set. Per-set because each publisher draws boundaries differently.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `standard_set_id` | `uuid` | no | — | FK → `standard_sets.id` (cascade on delete). |
| `key` | `text` | no | — | Slug: `10-under`, `11-12`, `13-14`, etc. |
| `label` | `text` | no | — | Human label: `10 & under`, `11-12`. |
| `min_age` | `integer` | yes | — | Lower bound inclusive. Null means unbounded. |
| `max_age` | `integer` | yes | — | Upper bound inclusive. Null means unbounded. |
| `display_order` | `integer` | no | — | Rank for pickers. |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated |

Constraints: `UNIQUE (standard_set_id, key)`.

#### `standard_cuts`

One cut time for a `(set, level, age_group, event, course, sex)` tuple. Replaces `motivational_standards`.

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `standard_set_id` | `uuid` | no | — | FK → `standard_sets.id` (cascade on delete). |
| `standard_level_id` | `uuid` | no | — | FK → `standard_set_levels.id` (restrict on delete). |
| `age_group_id` | `uuid` | no | — | FK → `standard_set_age_groups.id` (restrict on delete). |
| `event_distance` | `integer` | no | — | |
| `event_stroke` | `swim_stroke` | no | — | |
| `course` | `course` | no | — | |
| `sex` | `sex` | no | — | |
| `cut_time_hundredths` | `integer` | no | — | Maximum qualifying time. `CHECK (> 0)`. |
| `created_by` | `uuid` | yes | — | FK → `profiles.id` (restrict on delete). |
| `created_at` | `timestamptz` | no | `now()` | |
| `updated_at` | `timestamptz` | no | `now()` | Auto-updated |

Constraints: `UNIQUE (standard_set_id, standard_level_id, age_group_id, event_distance, event_stroke, course, sex)`.

**Order invariant.** Within a `levels` set, the cuts for a `(set, age_group, event, course, sex)` slice must stay strictly faster from slow level to fast level. The `/coach/standards` admin surface enforces this inside a transaction that locks the full slice with `SELECT ... FOR UPDATE on standard_cuts`. See ADR 039.

#### `standard_cuts_audit`

One row per edit on a `standard_cuts` row. Written in the same `db.transaction()` as the cut UPDATE (CLAUDE.md audit-log rule).

| Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|
| `id` | `uuid` | no | `gen_random_uuid()` | Primary key |
| `standard_cut_id` | `uuid` | no | — | FK → `standard_cuts.id` (cascade on delete). |
| `previous_cut_hundredths` | `integer` | no | — | Value before this edit. The earliest row per cut is the "original" the reset action restores to. |
| `new_cut_hundredths` | `integer` | no | — | Value after this edit. |
| `changed_by` | `uuid` | yes | — | FK → `profiles.id` (**set null** on delete, migration 0107). Coach account deletion must not be blocked by audit rows. |
| `changed_at` | `timestamptz` | no | `now()` | |
| `reason` | `text` | yes | — | Free-text note. `reset_to_original` for reset rows. |

RLS is enabled on all five tables.

**API behaviour:**
- `GET /coach/standards/sets` — list every set with its levels, age groups, and the courses that actually have cuts loaded.
- `GET /coach/standards?setId=&course=&ageGroupId=&sex=` — grid for a slice: rows = events, columns = levels for `levels` sets (single column for `qualifying`).
- `PATCH /coach/standards/:cutId` — edit one cut. Validates positive time + the strictly-faster invariant inside a transaction that locks the slice. Writes `standard_cuts_audit` in the same transaction.
- `POST /coach/standards/:cutId/reset` — restore the earliest audit row's `previous_cut_hundredths`. Audited. Rejected with the same 422 shape as a normal edit if restoring would break order.
- `GET /coach/standards/:cutId/audit` — audit history for the drawer.

All endpoints are coach-only through the `/coach` mount.

---

## Conventions

- All tables use `id` as a UUID primary key (`gen_random_uuid()`), except `household_members` (composite PK `(household_id, profile_id)`), `skill_level_descriptors` (composite PK `(skill_id, level)`), `skill_dependencies` (composite PK `(skill_id, depends_on_skill_id)`), and `rating_scale_levels` (integer PK `level`)
- `created_at` and `updated_at` on every table, auto-managed by Drizzle
- Soft deletes via a nullable timestamp (`archived_at` on swimmers and skills, `disabled_at` on profiles); no hard deletes on domain entities
- Schema is defined in `apps/api/src/db/schema.ts`; types flow through `packages/shared`
