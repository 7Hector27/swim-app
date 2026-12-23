# Pool requests on the coach dashboard

Adds a "Pool requests" card to the coach dashboard that lists pending
home-pool approvals, mirrors the Booking requests card, and completes
the half-shipped `parent_pool_added` notification so the bell actually
renders those rows without 502-ing.

## Decisions

- **Stat count**: pool requests roll into the existing "Requests to
  review" tile on the coach dashboard. One number keeps the dashboard's
  mental model as "things waiting on me" and avoids widening the stat
  grid past four slots.
- **Notification category**: reuse the existing `parent_pool_added`
  category that the parent-side home-pool POST already writes
  (`apps/api/src/routes/parentHomePools.ts`). The DB CHECK constraint
  already permits it; the shared Zod enum and the bell renderer were
  the missing halves. No new category is introduced.
- **Preference toggle**: new `poolApprovalEnabled` boolean on the
  coach notification preferences, defaulting to `true` so existing
  coaches start opted in.
- **Drive time**: the pending list shows "{N} min from {default
  shared pool name}" where the default pool is `resolveDefaultPool`
  against today's LA date (ignoring home pools, so the baseline is
  Jason's main named pool for the day). "Drive time unavailable" when
  the stored matrix row is absent or `driveTimeFailedAt` is set.
- **Reject reason**: reuses the existing coach-family-detail reject
  flow (`RejectParentHomePoolBodySchema` requires `reason`). The card
  surfaces a dialog that collects the reason before calling the same
  POST.

## Scope

### Turn 1 — backend (API + shared + migration + tests)

Commits:

1. **Shared enum fix** (standalone — this unblocks the broken coach bell
   list today). Add `parent_pool_added` to
   `CoachNotificationCategorySchema` plus any shared payload type the
   bell renderer will need. Update the pinning test that keeps the DB
   enum, the shared enum, and the bell renderers in lockstep.
2. **DB + preferences**. Drizzle schema + migration adding
   `pool_approval_enabled` (boolean, not null, default true) to
   `coach_notification_preferences`. Preferences service defaults +
   round-trip. Shared `CoachNotificationPreferencesSchema` adds
   `poolApprovalEnabled`.
3. **Push mapping**. `isCategoryEnabled` in the notification sender
   maps `parent_pool_added` → `poolApprovalEnabled`.
4. **Pending endpoint**. `GET /coach/home-pools/pending` returns the
   list across all households with drive time to the default shared
   pool today. Shared response schema. Integration test.
5. **Stats rollup**. `coachStats.pendingRequests` adds pending home
   pool count.

Backend tests to update / add:
- shared category/renderer pinning test
- preferences shape test
- coach stats integration test (count includes pools)
- coach home-pools pending integration test (happy path + drive-time
  unavailable + empty state)

### Turn 2 — UI (web + web tests) — waits for user review

Items:
7. `PoolRequestsCard` with Approve + Reject, reuses existing server
   actions from `/coach/families/[id]`, links row to the family page.
8. Coach bell renderer for `parent_pool_added` (title / body /
   clickUrl).
9. `PreferencesForm` toggle for `poolApprovalEnabled`.

Web tests to update / add:
- coach dashboard header + failures tests already cover the stats
  tile; no change needed beyond rendering.
- new PoolRequestsCard test (empty, list, drive-time unavailable,
  Approve + Reject wired).
- notifications preferences form test (toggle present + round-trip).
- coach bell test (new category renders a row with the right link).

Not in scope here:
- Converting the parent-side auto-approved `parent_pool_added` bell
  into a quieter info row. Left for a separate pass.
- Re-architecting the family detail decision dialog. The dashboard
  card calls the same actions and keeps the family page as the
  canonical approve/reject surface.

## Progress log

Updated as commits land.

| Step | Commit | Status |
|---|---|---|
| 1. Shared enum fix (parent_pool_added) | 7813814 | committed |
| 2. DB column + preferences shape | ab99a98 | committed |
| 3. Push mapping | d4ab60f | committed |
| 4. Pending endpoint + shared response schema | 07c433c | committed |
| 5. Stats rollup | pending commit | in review |
| 7. PoolRequestsCard | — | pending (turn 2) |
| 8. Bell renderer | — | pending (turn 2) |
| 9. Preferences toggle | — | pending (turn 2) |
