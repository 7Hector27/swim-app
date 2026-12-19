# Pools management — build progress

Branch: `fix/jason-review-round-1`.
Plan approved earlier in this chat with these amendments:

1. Reschedule (parent + coach): keep the lesson's current pool unless that pool is hidden or closed on the new date; then preselect the resolver's default for the new date.
2. Yearly closure impact preview and auto-move: don't iterate a year or two of dates. Check each upcoming lesson at that pool with `yearlyClosureCoversDate`. Lessons book at most ~10 weeks out.
3. Resolver, auto-move, booking pickers only consider shared pools (`household_id IS NULL`). Home pools are never a default or auto-move target. Needs a test.
4. After each migration, `pnpm db:generate` must report no drift (timeout, no stdin).

Open-question answers Jason approved:
- Reuse `LessonRescheduled.tsx` with a payload flag `movedForClosure: true`.
- Yearly closure form uses two pickers (month, day).
- "Needs attention" only per-pool on the Pools page (no global badge).
- Hide-pool action is blocked by a dialog listing lessons that couldn't move (swimmer, date, time).
- Priority is auto-bumped on the full ordered list sent by the Pools page.

## Done (backend, committed in this commit)

- **Schema**: `lesson_locations` now has `priority integer NOT NULL DEFAULT 999`. `is_default` and `sort_order` dropped. The partial unique index `lesson_locations_one_default_named` (from migration 0094) is dropped.
- **Migration 0109** (`apps/api/src/db/migrations/0109_lesson_locations_priority.sql`): applied to local + test stacks. Backfills priority from `sort_order` so Egret stays at 1, Swallows at 2, The Commons at 3 per the 0012 seed.
- **Shared schema** (`packages/shared/src/schemas/booking.ts`):
  - `LessonLocationSchema.isDefault` and `.sortOrder` removed; `.priority` added.
  - `CreateLocationBodySchema.sortOrder` removed.
  - `PatchLocationBodySchema.isDefault` and `.sortOrder` removed.
  - New `PatchLocationsOrderBodySchema` for the bulk reorder endpoint (not yet wired on the API).
- **API routes**:
  - `GET /locations` (parent): sorts by `priority ASC, created_at ASC` and returns `priority` in the response.
  - `GET /coach/locations`: same sort.
  - `POST /coach/locations`: assigns `priority = max(existing) + 1` inside a transaction. Drops the `sortOrder` body field.
  - `PATCH /coach/locations/:id`: strips the `isDefault` flip logic; keeps name/address/city/state/zip/isActive edits.
- **Web — stopgap**:
  - `apps/web/src/content/CoachAvailabilityContent/PoolsCard.tsx`: default-radio removed. The card still lists pools + closures and shows a static "Default" badge on the top-priority active shared pool so the Availability page doesn't regress visually. Final Pools page replaces this card (TODO below).
  - `apps/web/src/content/CoachAvailabilityContent/actions.ts`: `setDefaultPoolAction` deleted.
  - `apps/web/src/app/coach/book/page.tsx`: preselect picks the top-priority active shared pool (date-aware refinement is a TODO in the picker itself).
  - Six test fixtures updated for the type change; `poolsCardDefault.test.tsx` and `defaultPool.integration.test.ts` deleted per plan.

## Done (backend, landed this session)

- **Migration 0110** (`apps/api/src/db/migrations/0110_pool_closures_yearly.sql`): `pool_closures_yearly` table with month/day CHECK constraints and an index on `location_id`; seeded Egret's Nov 1 → Feb 28 rule. The 0109 snapshot is hand-synced; `pnpm db:generate` reports "No schema changes, nothing to migrate".
- **Shared helpers** (`packages/shared/src/lib/`): `yearlyClosureCoversDate` and `resolveDefaultPool` with full Vitest coverage (22 + 10 cases: wrap, leap-year Feb 29 at the 400-year boundary, start/end boundaries, shared-only filter, tie-break by `createdAt`).
- **Slot engine integration** (`apps/api/src/lib/slots.ts` + every caller): `SlotParams.yearlyClosures?` threaded through `computeAvailableSlots`, `diagnoseSlotRejection`, and `classifyDaySlots`. New helpers `fetchPoolClosuresYearly` + `selectYearlyClosuresForLocation` in `availabilityQueries.ts`. The booking + batch-preview + batch-create + reschedule paths all load yearly closures and pass them to the engine; the pool_closed error now fires on either kind.
- **Yearly closure CRUD** at `/coach/pool-closures-yearly` (GET / POST / PATCH / DELETE). POST + PATCH include the impact-lessons preview (per-lesson scan with `yearlyClosureCoversDate` — no calendar iteration).
- **Bulk reorder endpoint** PATCH `/coach/locations/order`: takes the full ordered id list, rewrites `priority = index + 1` in a transaction, rejects incomplete / unknown ids.
- **Email flag**: `LessonEmailPayload.movedForClosure: boolean | null` + `EnqueueLessonEmailInput.movedForClosure?: boolean`. `LessonRescheduled.tsx` switches the heading, preview, and body copy to "Your lesson moved to a new pool" when the flag is set; the "Was / Now" time block is skipped since the time doesn't change.
- **Auto-move engine** (`apps/api/src/services/poolAutoMove.ts`): per-lesson walker that finds the next-priority shared pool that's active, not closed on the lesson's LA date, and has a matching slot. On success it rewrites `location_id`, bumps `moved_at`, resets `calendar_sync_status = 'not_synced'`, enqueues a `lesson_rescheduled` outbox row with `movedForClosure: true`, and writes a `coach_audit_log` row with action `lesson_auto_moved`. All in-transaction. Three callers:
  - POST `/coach/pool-closures` (one-off) returns `autoMove: { moved, needsAttention }`.
  - POST `/coach/pool-closures-yearly` same.
  - PATCH `/coach/locations/:id` with `isActive: false` runs auto-move first; if any lesson lands in `needsAttention`, the endpoint returns 409 `pool_hide_blocked` with the list and the row's `isActive` stays true (transaction rolls back the engine writes too).
  - POST `/coach/lessons/:id/auto-move` — single-lesson version for the "Move to next open pool" button.
  - Post-commit fan-out runs `syncLessonToGoogle` + `sendLessonEmailOutboxRow` via `queueMicrotask`.
- **Integration test** (`apps/api/src/__tests__/integration/poolAutoMove.integration.test.ts`): three scenarios — closure moves Egret → Swallows and verifies location flip + `calendar_sync_status` reset + outbox row + audit row + balance unchanged; closure with every other pool hidden lands the lesson in `needsAttention` without touching the row; single-lesson endpoint moves on demand.

## Done (UI, uncommitted — waiting for Jason's walkthrough)

- **Nav** (`CoachNav.tsx`): "Pools" entry added to desktop nav + More sheet (both after Availability). New `PoolsIcon` sits in the sheet-icon map.
- **Pools page** (`/coach/pools`):
  - `apps/web/src/app/coach/pools/page.tsx` — requireAuth + coach-only redirect; fetches `fetchCoachLocations` + `fetchPoolClosures` + `fetchPoolClosuresYearly` in parallel; throws on failure.
  - `apps/web/src/content/CoachPoolsContent/` — the full page shell:
    - `CoachPoolsContent.tsx` — top-level page with the ordered pool list, Default-for-today badge (from `resolveDefaultPool`), per-pool one-off + yearly closures, Needs-attention per pool, Hidden collapsed section, toast, 409 hide-blocked dialog.
    - Reorder: up/down buttons on phone; HTML5 drag-and-drop with drop-indicator shadows on desktop; both call `patchLocationsOrderAction` with optimistic update and revert-on-error.
    - Hide pool: `patchCoachLocationAction` with `isActive: false`; 409 pool_hide_blocked surfaces `HideBlockedDialog` listing unmoved lessons; auto-move summary becomes the toast.
    - One-off closure: reuses `PoolClosureFormModal` + `PoolClosureImpactModal` from CoachAvailabilityContent. After save, the server's `autoMove` summary feeds the toast + Needs-attention list.
    - Yearly closure: new `YearlyClosureFormModal` with two month-day pickers; same summary flow.
    - "Move to next open pool" button fires `autoMoveLessonAction` and removes the row from Needs-attention on success.
    - `PoolFormModal` for create/edit pool (name + address).
- **Web API client** (`apps/web/src/lib/api/coachAvailability.ts`):
  - Yearly closure CRUD (`fetchPoolClosuresYearly` / `createPoolClosureYearly` / `patchPoolClosureYearly` / `deletePoolClosureYearly`).
  - Location CRUD + reorder (`createCoachLocation`, `patchCoachLocationFull`, `patchLocationsOrder`). `patchCoachLocationFull` returns a discriminated result — surfaces the 409 `pool_hide_blocked` list for the Pools page's blocked dialog.
  - `autoMoveLesson` for POST /coach/lessons/:id/auto-move.
  - Extended `createPoolClosure` and `createPoolClosureYearly` parse to retain the server's extra `autoMove` field (both POSTs return it on top of the base mutation response).
  - Dropped the old no-op `patchCoachLocation` from `coachBooking.ts`.
- **Server actions** (`apps/web/src/content/CoachPoolsContent/actions.ts`): thin wrappers over each client call; matches CoachAvailabilityContent patterns.
- **Availability page**: `PoolsCard` is now read-only (lists pools in priority order, per-pool one-off + yearly closures, "Default for today" via resolver, "Hidden" chip for inactive pools, + "Manage pools" link). The closure form state + handlers + modal JSX removed from `CoachAvailabilityContent.tsx`. Page loader fetches `fetchPoolClosuresYearly` and threads it through.
- **Coach book preselect** (`apps/web/src/app/coach/book/page.tsx`): server-side `resolveDefaultPool({ ..., forDateLA: todayLA() })` with full closure data replaces the stopgap "top-priority active pool" first-pass default. Falls back to the first pool when the resolver can't find a survivor.

## Still to do (UI, next pass)

- **Booking pickers — client-side re-resolve on date change**:
  - `Step2TimePicker` (coach): pass `oneOffClosures` + `yearlyClosures` as props; call `resolveDefaultPool` when `mondayStr` / `selectedPhoneDay` changes. Track `pickedByUser` so manual picks stick. Add DEFAULT badge + "Closed" disabled option per date in the picker tabs.
  - `BookCalendarContent` (parent): same, but needs a parent-facing closures endpoint (`GET /pool-closures` + `GET /pool-closures-yearly` under `requireParent`) because the current `/locations` response doesn't include closures. Alternative: fold closures into the GET /locations response. Backend addition — not in this round.
- **Reschedule — keep-pool-unless-hidden-or-closed on new date**:
  - `CoachRescheduleContent`: thread closure data through from the page loader, and in the date-change handler re-resolve if the current pool is hidden OR closed on the new LA date.
  - `RescheduleContent` (parent): blocked on the parent closures endpoint above.
- **Pools page — persistent Needs-attention on page load**: current behavior is transient — needsAttention only populates from closure-save + hide-pool responses. For a full "lessons currently stuck at this pool" list on page load, add a backend endpoint like `GET /coach/pools/needs-attention` that enumerates upcoming lessons at each shared pool whose LA date falls inside any current/future closure at that pool.
- **Closures on home pools**: `/coach/pool-closures-yearly` rejects home pools with `pool_closures_yearly_shared_pools_only`. UI already only offers shared pools in the form select.

### UI — Pools page (`/coach/pools`, coach-only) (OLD plan text — superseded by Done block above)
- Table `pool_closures_yearly`:
  - `id`, `location_id FK → lesson_locations (ON DELETE CASCADE)`, `start_month` 1–12, `start_day` 1–31, `end_month`, `end_day`, `note` TEXT NULL (≤500), `created_at`, `updated_at`.
  - Check constraints on month/day ranges.
  - Index on `location_id`.
- Seed Egret: `(11, 1) → (2, 28)`.
- Use `--custom` again (Drizzle will have column-rename prompts to avoid).
- Verify no drift with `pnpm db:generate` after.

### Shared helpers (`packages/shared/src/lib/`)
- `yearlyClosureCoversDate(yc, "YYYY-MM-DD")`:
  - `(start_month, start_day) <= (end_month, end_day)` → single-year window.
  - `(start_month, start_day) > (end_month, end_day)` → wraps, covers `Nov 1 → Dec 31` OR `Jan 1 → Feb 28`.
  - Leap-year Feb 29: if end is `(2, 28)` and date is a leap-year Feb 29, treat as inside the window.
  - Boundary dates (start-day and end-day inclusive).
- `resolveDefaultPool({ pools, oneOffClosures, yearlyClosures, forDateLA })`:
  - Filters pools: `household_id IS NULL`, `is_active = true`, not one-off-closed on date, not yearly-closed on date.
  - Sort by `(priority ASC, created_at ASC)`, return first id or `null`.
- Unit tests: wrap, leap year, boundaries, shared-pools-only filter.

### API — yearly closures
- `GET /coach/pool-closures-yearly` — list.
- `POST /coach/pool-closures-yearly` — create. Impact preview: query upcoming (pending + approved) lessons at that pool, filter in JS via `yearlyClosureCoversDate`.
- `PATCH /coach/pool-closures-yearly/:id` — edit. Same preview.
- `DELETE /coach/pool-closures-yearly/:id`.
- Slot engine: `apps/api/src/lib/slots.ts` takes a new `yearlyClosures` param; both one-off and yearly must miss the date for the slot to open.
- Booking validation on POST /lessons and POST /lessons/batch: run both closure checks.

### API — locations
- `PATCH /coach/locations/order` with `PatchLocationsOrderBodySchema`. Rewrite priority = index + 1 inside a transaction. Bulk reorder is how the Pools page saves drag/up-down changes.
- Hide-pool path: when `PatchLocationBody.isActive = false`, call the auto-move engine for every upcoming lesson at that pool. If some can't move, return 409 with the list `{ lessonId, swimmerNames, startsAt, reason }[]`. Pools page shows the dialog.

### Auto-move engine (`apps/api/src/services/poolAutoMove.ts` or similar)
- `autoMoveLessonsForClosure(tx, closureId, kind)` and `autoMoveLessonsForPoolHide(tx, locationId)`:
  1. Pull affected upcoming lessons (pending + approved, future, at that pool).
  2. For each lesson, walk pools in `priority ASC`, skipping current pool + hidden pools. For each candidate, call `computeAvailableSlots` (from `apps/api/src/lib/slots.ts`) with that pool + lesson's `startsAt` / `durationMinutes` / swimmer count. First pool with a matching slot wins.
  3. On success:
     - `UPDATE lessons SET location_id = <new>, moved_at = now(), calendar_sync_status = 'not_synced'`.
     - `enqueueLessonEmail(tx, { event: 'lesson_rescheduled', lessonId, actorRole: 'coach', previousStartsAt: null, movedForClosure: true })` — needs a new payload field + ADR-028 alignment.
     - `INSERT household_audit_log action: 'lesson_auto_moved', payload: { fromLocationId, toLocationId, closureId?, closureYearlyId?, reason: 'pool_closed' | 'pool_hidden' }`.
  4. On no-slot: leave untouched. Returns `needsAttention` list.
  5. Post-commit: `queueMicrotask(syncLessonToGoogle(id))` + `queueMicrotask(sendLessonEmailOutboxRow(outboxId))` per moved lesson.
- `POST /coach/lessons/:id/auto-move` wraps the per-lesson version of this engine for the Pools page "Needs attention" button.
- Price and balance are not touched.

### Email template
- `apps/api/src/services/emails/templates/LessonRescheduled.tsx`: accept `movedForClosure` from the outbox payload. When true, swap the subject + intro copy to "Your lesson moved to a new pool"; keep the LessonCard which already renders the new location.
- Thread the field through `enqueueLessonEmail` in `apps/api/src/services/emails/outbox.ts`.

### UI — Pools page (`/coach/pools`, coach-only)
- New route `apps/web/src/app/coach/pools/page.tsx` + `apps/web/src/content/CoachPoolsContent/CoachPoolsContent.tsx`.
- Nav wiring: `apps/web/src/components/CoachNav/CoachNav.tsx` — add entry in `MORE_SHEET_BASE` (after Availability) and `DESKTOP_NAV_BASE`.
- Per-pool card:
  - Name + address (edit modal).
  - Priority chip (1st/2nd/3rd).
  - Hide/Unhide. Hide calls PATCH with the auto-move path; dialog on 409 lists unmoved lessons.
  - One-off closures (reuse `PoolClosureFormModal`).
  - Yearly closures with a new `YearlyClosureFormModal` (two month-day pickers).
  - "Needs attention" list — lessons at this pool that fall inside any closure (one-off or yearly). Each row has "Move to next open pool" button → POST /coach/lessons/:id/auto-move.
- Reorder: drag handle on tablet+; up/down buttons on phone. Autosave via PATCH /coach/locations/order.
- Toast after closure save: "5 lessons moved to Swallows Park. 0 need attention."

### UI — booking preselect
- `apps/web/src/content/BookCalendarContent/BookCalendarContent.tsx`: when the selected date changes and the user hasn't manually overridden the pool, call `resolveDefaultPool(..., forDate)` to update `locationId`. Track a `pickedByUser` bool so manual picks are sticky.
- `apps/web/src/content/CoachBookLessonContent/Step2TimePicker.tsx`: same.
- DEFAULT badge: keyed on resolver output for the selected date.
- Closed pools disabled in the picker with a "Closed <date>" hint.

### UI — reschedule
- `apps/web/src/content/RescheduleContent/RescheduleContent.tsx` and `apps/web/src/content/CoachRescheduleContent/CoachRescheduleContent.tsx`: when the user picks a new date, if the lesson's current pool is hidden OR closed on that date, call the resolver and set `locationId` to the result. Otherwise keep the lesson's pool.

### Final checks
- `pnpm typecheck`, `pnpm lint`.
- `pnpm test:integration` for the full backend suite.
- `pnpm --filter web build`.
- Run `pnpm db:generate` after both migrations (clamp-timeout; no stdin) — must print "No schema changes, nothing to migrate".
