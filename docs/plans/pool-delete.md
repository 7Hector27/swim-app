# Home pool deletion

Rework parent `DELETE /households/me/home-pools/:poolId` from today's
hide-on-is_active=false to a real delete with history preservation,
and add a coach-side delete surface that follows the same rules.

## Decisions

- **Hard delete vs stub**: a pool with zero referencing lessons is
  hard-deleted — `pool_drive_times` cascades via its CASCADE FKs
  (ADR 044 migration 0115). A pool with past-only lessons keeps a
  stub row so `lessons.location_id` joins still render the pool
  name; address fields are scrubbed and `deleted_at` is set.
- **Upcoming lessons block deletion**, same error contract as
  today's hide block but with a new code (`home_pool_delete_blocked`
  so clients can tell the two surfaces apart).
- **Scrub set**: `address`, `city`, `state`, `zip` → empty strings
  (the text columns are NOT NULL); `approval_reason`,
  `drive_time_failed_reason`, `drive_time_failed_at` → NULL;
  `approval_status` → `'approved'` (the schema default — a deleted
  pool is not in any workflow state, so pending/rejected can't
  linger on the stub); `is_active = false`,
  `is_default_home_pool = false`; `deleted_at = now()`. `name` is
  kept so lesson history still shows the pool. `priority` is left
  alone — it's a sort key for shared pools, never read on a home
  pool. The schema has no lat/lng/placeId columns (verified against
  `apps/api/src/db/schema.ts:493-559`), so empty-string scrubs are
  exhaustive for location data.
- **`deleted_at` column, new**: distinguishes a scrubbed stub from a
  coach-hidden-but-recoverable pool so the coach's "Hidden" collapser
  on the family page and the `/unhide` route don't try to surface
  deleted stubs. NULL for live or hidden pools, timestamp for stubs.
- **Bell sweep on parent delete too**: deleting a pending pool
  closes out the matching `parent_pool_added` bells
  (`category='parent_pool_added' AND payload->>'poolId' = $poolId
  AND read_at IS NULL`). Same sweep the approve/reject path landed
  in `a5e7772`.
- **Pending list and stats excludes stubs**:
  `GET /coach/home-pools/pending` adds `deleted_at IS NULL` to its
  WHERE. `coachStats.pendingRequests` pool count adds the same
  filter. Belt-and-suspenders — `is_active = true` already excludes
  stubs today, but stacking both keeps the semantic clear.
- **Audit**: new actions `parent_home_pool_deleted` and
  `coach_home_pool_deleted`, payload `{ poolId, mode: 'hard' |
  'stub' }` (no address).
- **Email**: new `decision: 'removed'` on the existing
  `parent_home_pool_decided` outbox event. Sender picks up on the
  decision field; template is short and name-only (no address).
  Parent-initiated deletes do NOT email the family — the family
  already knows, same stance the current parent delete takes.
- **Coach surface**: new `POST /coach/households/:id/home-pools/
  :poolId/delete`, kept distinct from the existing
  `DELETE /coach/households/:id/home-pools/:poolId` (hide) +
  `/unhide` pair. UI will only surface Delete for home pools per
  user direction; hide/unhide stays wired but unsurfaced.
- **Stub-safe rendering**: the four `.ics` LOCATION builders and the
  `LessonCard` email template both construct `name, address, city,
  state zip` — a stub produces the ugly `"Pool, , , CA "`. These are
  backend surfaces and fit inside the delete work: fall back to
  `name` alone when `address` is empty. Client-side renderers
  (`LessonDetailContent`, `CoachLessonDetailContent`) are the UI
  equivalent and land in the UI review.
- **80 hidden pools cleanup**: one-off idempotent SQL script under
  `docs/sql/` that applies the same hard/stub rules to the existing
  `is_active = false` rows. Not a migration. User runs manually when
  ready.

## Commits

| # | Scope | Branch state |
|---|---|---|
| 1 | Drizzle schema + migration: add `deleted_at` to `lesson_locations`. Apply to both stacks. | pending |
| 2 | `parent_home_pool_decided` adds `decision: 'removed'` (types + outbox + sender copy). | pending |
| 3 | Parent `DELETE` rewrite: decision tree + stub scrub + bell sweep + audit. Change 409 code to `home_pool_delete_blocked`, update the one web caller in the same commit. Integration tests for the four parent paths. | pending |
| 4 | Coach `POST /coach/households/:id/home-pools/:poolId/delete`: same tree + email + bell sweep + audit. Filter stubs from `/coach/home-pools/pending` and `coachStats`. Integration tests for three coach paths. | pending |
| 5 | Stub-safe `.ics` LOCATION + `LessonCard` email template (backend bits only). | pending |
| 6 | One-off cleanup SQL for the 80 hidden pools. Standalone file, not a migration. | pending |

## Tests to add (backend only, per turn scope)

New file `apps/api/src/__tests__/integration/homePoolDelete.integration.test.ts`:

Parent paths:
- no-lesson delete → 204, row gone, drive-times gone, pending-list row gone
- past-only delete → 204, stub row (address empty, deleted_at set,
  is_active=false, name preserved), drive-times gone, bells for the
  pool cleared, pending-list hidden
- upcoming delete → 409 `home_pool_delete_blocked`, row untouched
- parent deleting another household's pool → 404

Coach paths:
- no-lesson delete → 204, row gone, email outbox row with
  decision='removed', bells cleared, audit row
- past-only delete → 204, stub, email, bells cleared, audit
- upcoming delete → 409 `home_pool_delete_blocked`, row untouched,
  no email, no audit

## Hidden-pool cleanup note

Count snapshot on manual stack: 80 rows, all `is_active = false`
home pools with 0 upcoming lessons. Addresses still populated — none
are stubs yet. Mostly `"Smith Family Pool / 123 Pool Lane"` leftovers
from integration test fixtures. Users decides timing; script lives
in `docs/sql/cleanup-hidden-home-pools.sql` and is idempotent against
re-runs.
