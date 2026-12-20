# 042 — Pool priority, yearly closures, and auto-move

**Date:** 2026-12-19
**Status:** Accepted
**Related:** ADR 040 (household home pools — resolver short-circuit for `is_default_home_pool`), `docs/plans/pools-management.md`, `apps/api/src/db/migrations/0109_lesson_locations_priority.sql`, `apps/api/src/db/migrations/0110_pool_closures_yearly.sql`, `apps/api/src/services/poolAutoMove.ts`, `packages/shared/src/lib/resolveDefaultPool.ts`, `packages/shared/src/lib/yearlyClosureCoversDate.ts`

## Context

`lesson_locations` carried a boolean `is_default` plus an integer `sort_order`, protected by a partial unique index "one default named pool." That model couldn't express "Egret is the default, Swallows is the fallback when Egret is closed" — only one pool at a time wore the badge, and the booking pickers had no second-choice to walk to.

Yearly closures were absent from the schema. Jason's actual operating rule — "Egret is closed Nov 1 through Feb 28 every winter" — was being hacked in as per-year one-off closures. Skipping a year silently opened Egret in December. The one-off closures table also forced Jason to recreate the rule in October every year.

Hiding a pool with upcoming lessons at it had no story. The parent and coach surfaces both read "which pools are active" from `is_active`, but there was no path to tell the parents "your Tuesday lesson moved to Swallows because Egret is being drained for a week." Jason was emailing families by hand.

Integration test fixtures compounded the problem. Every slot-picker test picked the "first active pool" with `.limit(1)` and no `ORDER BY`, which in practice returned Egret (the first row inserted by the 0012 seed). The moment the test clock rolled past Nov 1, dozens of integration tests threw "no available slot within 10 weeks" against a freshly migrated DB — and started passing again only after a different test (`parentPoolClosures`) happened to delete the Egret seed earlier in the run order.

Four constraints shaped the decision:

- The booking pickers, the reschedule flow, the coach's auto-approval trust at a pool, and the auto-move engine all need one answer to "which shared pool should this lesson be at on this date?" That answer has to consider closures (one-off and yearly) and walk pools in a stable, coach-visible order.
- Yearly closures have to work without reseeding every year. A single rule keyed on `(month, day)` pairs is enough; the engine evaluates it per-date.
- The test suite must not depend on the real calendar. A test that passes in July and fails in December is a trap.
- The home pools work in ADR 040 lands on top of this. The resolver has to be composable with the home-pool default short-circuit without leaking home pools into the shared-pool fallback.

## Decision

### 1. Priority replaces `is_default` + `sort_order`

Migration `0109_lesson_locations_priority.sql`:

- Adds `priority integer NOT NULL DEFAULT 999` to `lesson_locations`.
- Backfills `priority` from the old `sort_order` for named / shared pools (`household_id IS NULL`). Home pools default to 999 and don't participate in the shared ordering.
- Drops the partial unique index `lesson_locations_one_default_named` (migration 0094).
- Drops the `is_default` and `sort_order` columns.

Shared pool ordering is now a single signal: lower priority wins. The 0012 seed stays Egret=1, Swallows=2, The Commons=3.

`PATCH /coach/locations/order` accepts a full ordered id list and rewrites `priority = index + 1` inside a transaction. Incomplete or unknown ids are rejected — the Pools page sends the whole list on every reorder.

### 2. Yearly closures

Migration `0110_pool_closures_yearly.sql`:

- Adds `pool_closures_yearly(location_id, start_month, start_day, end_month, end_day, note)` with month and day CHECK constraints, an index on `location_id`, and `ON DELETE CASCADE` on the FK.
- Seeds the Egret winter rule: `(11, 1) → (2, 28)`. The seed is guarded by `NOT EXISTS` so re-apply is a no-op.

`yearlyClosureCoversDate(rule, dateIsoLA)` in `packages/shared/src/lib/yearlyClosureCoversDate.ts` handles the two shapes:

- Non-wrap: `(start_month, start_day) <= (end_month, end_day)` is a single-year window, both ends inclusive.
- Wrap: `(start_month, start_day) > (end_month, end_day)` crosses the year boundary (Nov 1 → Feb 28 covers Nov 1–Dec 31 AND Jan 1–Feb 28).

Leap-year Feb 29 is pulled inside a rule that ends on Feb 28 — ending the Egret rule on Feb 27 is the way to exclude Feb 29.

### 3. Default-pool resolver — shared pools only

`resolveDefaultPool({ pools, oneOffClosures, yearlyClosures, forDateLA })` in `packages/shared/src/lib/resolveDefaultPool.ts`:

1. Filters pools to `household_id IS NULL`, `is_active = true`, not one-off-closed on the date, not yearly-closed on the date.
2. Sorts the survivors by `(priority ASC, createdAt ASC)` and returns the first id — or null when no shared pool is open on that date.

The resolver is pure, deterministic, and runs the same way on the server and the client. Booking pickers (parent + coach), the reschedule flow (parent + coach), `/coach/book` server-side preselect, the auto-move engine, and the Pools page's "Default for today" badge all call it.

**Shared pools only** is the load-bearing invariant: home pools never enter the shared fallback. ADR 040 composes with this by adding a short-circuit before the shared-pool filter — if the input contains an active home pool with `isDefaultHomePool === true`, return its id — but the shared fallback itself never considers home pools. Shared-pool-only callers (auto-move, `/coach/pools` admin, the Availability `PoolsCard`, coach booking preselect) filter the pool list to `household_id IS NULL` before calling the resolver so the short-circuit is unreachable from those surfaces.

### 4. Auto-move engine (shared pools only)

`apps/api/src/services/poolAutoMove.ts` moves affected lessons when a shared pool goes closed or hidden. Per lesson:

1. Walk shared pools in `priority ASC`, skipping the current pool and any hidden pool.
2. For each candidate, call `computeAvailableSlots` (from `apps/api/src/lib/slots.ts`, now threaded with `yearlyClosures`) with the lesson's `startsAt` + `durationMinutes` + swimmer count. First candidate with a matching slot wins.
3. On success, inside the same transaction: `UPDATE lessons SET location_id = <new>, moved_at = now(), calendar_sync_status = 'not_synced'`; enqueue a `lesson_rescheduled` outbox row with `movedForClosure: true`; insert a `household_audit_log` row `action = 'lesson_auto_moved'`, `payload = { fromLocationId, toLocationId, closureId?, closureYearlyId?, reason: 'pool_closed' | 'pool_hidden' }`.
4. On no-slot: leave the row untouched. Returned in `needsAttention`.
5. Post-commit: `queueMicrotask(syncLessonToGoogle(id))` + `queueMicrotask(sendLessonEmailOutboxRow(outboxId))` per moved lesson.

Four callers:

- `POST /coach/pool-closures` (one-off closure create) returns `autoMove: { moved, needsAttention }` in the response.
- `POST /coach/pool-closures-yearly` same.
- `PATCH /coach/pool-closures` and `PATCH /coach/pool-closures-yearly` re-run the engine when the window expands — picks up newly-affected lessons without touching lessons already outside the window.
- `POST /coach/lessons/:id/auto-move` wraps the per-lesson version for the Pools page's "Move to next open pool" button.

Price and balance are never touched by the auto-move engine; the move is a location change, not a reschedule.

### 5. 409 `pool_hide_blocked` on hide

`PATCH /coach/locations/:id` with `isActive = false` runs auto-move first for every upcoming lesson at that pool. If any lesson lands in `needsAttention`, the endpoint returns 409 `pool_hide_blocked` with `{ lessonId, swimmerNames, startsAt, reason }[]`; the row's `isActive` stays `true` because the engine writes roll back with the transaction. The Pools page surfaces the list in a dialog so Jason can resolve the blockers manually (reschedule, cancel, or move to a specific pool) and retry the hide.

### 6. Yearly closure impact preview — per-lesson scan, no calendar iteration

`POST /coach/pool-closures-yearly` and `PATCH /coach/pool-closures-yearly/:id` compute impact by selecting upcoming (pending + approved) lessons at the pool and filtering in JS via `yearlyClosureCoversDate`. Lessons book at most ~10 weeks out (ADR 021's `bookingMaxAdvanceWeeks`), so a per-lesson scan is strictly cheaper than expanding the rule into dates and joining. The engine then auto-moves what it can and returns `needsAttention` for the rest in one response.

### 7. Parent-facing closures endpoints

`GET /pool-closures` and `GET /pool-closures-yearly` under `requireParent → requireHouseholdMember`. Scoped to shared pools (`household_id IS NULL`, `is_active = true`). The coach-authored `note` is stripped to null — parents see "closed" without the operational context. Reschedule and booking pickers call both endpoints so closure data is available on the client.

### 8. Calendar-independent test fixtures

Integration fixtures that need a shared pool must call `pickActiveSharedLocationIds(count)` in `apps/api/src/__tests__/integration/helpers.ts`. The helper joins `lesson_locations` with `pool_closures_yearly`, drops pools whose yearly rule covers today's LA date, and returns location ids ordered by `(priority, name)`. This closes three bugs at once:

- Tests that picked the first active pool with `.limit(1)` landed on Egret and threw "no available slot within 10 weeks" between Nov 1 and Feb 28.
- `parentPoolClosures.integration.test.ts` wiped the Egret seed in `beforeAll` and never restored it. The fix also updates that file to capture and reinsert the wiped rows so test order can't propagate the wipe to later files.
- `coachStats.integration.test.ts` anchored its "later this week" picks on `weekEnd` and `weekEnd - 1`, which collides with today on Saturdays. The fix walks the week picking two days that aren't today.

Removing the Egret seed from migration 0110 would have been the simpler-looking fix, but the seed encodes production truth. The test fixtures were the thing to repair.

## Consequences

- **Migrations:** 0109 (priority) and 0110 (pool_closures_yearly + Egret seed). Both land ahead of the UI work and are safe to re-apply.
- **Shared schema:** `LessonLocationSchema.isDefault` and `.sortOrder` removed; `.priority` added. `CreateLocationBodySchema.sortOrder` removed. `PatchLocationBodySchema.isDefault` and `.sortOrder` removed. New: `PatchLocationsOrderBodySchema`, `PoolClosureYearlySchema`, `CreatePoolClosureYearlyBodySchema`, `PatchPoolClosureYearlyBodySchema`, yearly CRUD response schemas.
- **API:** new CRUD on `/coach/pool-closures-yearly`; bulk reorder at `PATCH /coach/locations/order`; per-lesson move at `POST /coach/lessons/:id/auto-move`; parent read at `GET /pool-closures` + `GET /pool-closures-yearly`.
- **Email:** `LessonEmailPayload.movedForClosure: boolean | null`; `LessonRescheduled.tsx` swaps the subject + intro to "Your lesson moved to a new pool" when the flag is set and skips the Was/Now time block since the time doesn't change.
- **UI:** new `/coach/pools` page with drag-and-drop reorder, one-off and yearly closures per pool, Needs-attention lists, hide-pool with 409 dialog. The Availability page's `PoolsCard` goes read-only with a "Manage pools" link. Reschedule and booking pickers show a DEFAULT badge next to the resolver's winner and disable closed pools.
- **Composition with ADR 040:** the resolver's shared fallback ignores home pools, so the home-pool short-circuit in ADR 040 is the only path a home pool can win. Shared-pool-only callers (auto-move, coach book preselect, Availability PoolsCard) filter home pools out before calling the resolver so the short-circuit stays unreachable from those surfaces.
- **Audit:** `household_audit_log` grows a `lesson_auto_moved` action with the engine's payload.

## Alternatives considered

- **Keep `is_default` and add `priority` alongside.** Rejected: two signals for the same intent is a drift source. Priority subsumes default (default = priority 1 in practice), and the partial unique index "one default per pool" can be dropped outright.
- **Treat yearly closures as per-year one-off rows.** Rejected: Jason has to recreate the rule every October, and a skipped year silently reopens Egret in December. A single keyed-on-`(month, day)` rule evaluated per-date is correct and permanent.
- **Expand yearly closures into concrete date ranges for the impact preview.** Rejected: lessons book at most ~10 weeks out, so per-lesson scan with `yearlyClosureCoversDate` is strictly cheaper and avoids a calendar iteration code path that would need its own test coverage.
- **Remove the Egret closure seed from migration 0110 to stabilize the tests.** Rejected: the seed is production truth and the real bug was that test fixtures depended on the real calendar. Fixing the fixtures is cheap (one shared helper + three local test tweaks) and keeps production behavior intact.
- **Let auto-move consider home pools when no shared pool fits.** Rejected: home pools belong to specific families and the engine runs across lessons in bulk. Routing Family A's lesson to Family B's home pool is unacceptable; `needsAttention` is the correct outcome for a coach to resolve by hand.
