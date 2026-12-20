# Real drive times between pools, and parent-added home pools

Branch: `feature/drive-times` off `dev`. Working plan survives context clears — update it as backend lands.

## Context

Today's slot engine uses a flat 30-minute travel buffer between any two pools (`DEFAULT_TRAVEL_BUFFER_MINUTES` in `apps/api/src/lib/slots.ts:58`), with per-pair manual overrides in `travel_buffer_overrides`. That number is a guess, which costs bookable slots on close pools and risks double-booking on far ones. Separately, home pools are coach-managed only (ADR 040), which forces a text-Jason flow when a family moves.

This change replaces the flat buffer with real Google-sourced drive times per directional pair, and lets parents add their own home pool. Pools within a coach-set drive-time ceiling go live immediately with a notification; pools beyond go pending for Jason's approval on the family page. Coach booking stays unconstrained. Manual overrides keep winning. Home-pool addresses now leave the system (to Google Routes), which is a new privacy surface worth an ADR and the new `docs/legal-review.md`.

## User-confirmed choices + revisions

Original plan choices:
- Coach knobs (max family-pool drive 30; drive-time buffer 10) live on `availability_config`.
- Parent-pool pending state is an `approval_status` enum on `lesson_locations`.
- Create `docs/legal-review.md` listing third-party PII flows.
- Pending pools visible to the family with a "Pending Jason's approval" chip; rejected shows a reason.

Revisions in the approval message:
1. **Fake service only runs when `APP_ENV` is `local` or `test`.** On `dev`/`prod` with no key or on any Google failure, callers get `null` and the slot engine falls back to the 30-min default — never the fake. Fake values ≥ 5 min (so some pairs land within the family-pool limit and some don't).
2. **Buffer applied at read time, not at write time.** `pool_drive_times.minutes` stores Google's raw minutes for `source='google'` rows (manual rows are used as entered, no buffer). Slot engine adds `driveTimeBufferMinutes` to google rows only. Changing the buffer is immediate; no recompute.
3. **Never call Google inside a DB transaction.** For parent create: call Google first (routability + times), then one tx: pool row + drive-time rows + audit + notification. Same split on coach create/edit/recalculate.
4. **Add UI for the two settings on the coach availability settings page** (not the pools page). Approve/reject lives on `/coach/families/[id]`, not `/coach/households/[id]`.
5. **Rejecting a pool emails the family's owners/managers with the reason** — same channel as approval.
6. **Seed `docs/legal-review.md` with every flagged flow**, one row each:
   - Home pool addresses sent to Google Routes (ADR 044)
   - Full home-pool addresses on Jason's Google Calendar event descriptions (ADR 040)
   - Coach-created minor profiles without a parent account (ADR 038)
   - Minors' data in general — COPPA + California (AB 1584 / SOPIPA / CCPA)
   - Stripe payment data (cards, charge history) via ADR 036
   - Terms + payments/refund policy parents accept at checkout
   - Account deletion + refunds (ADR 034)
7. **Drop unused `latitude`, `longitude`, `google_place_id` columns.** Google Routes accepts address waypoints directly and geocodes inline. For TRAFFIC_AWARE, batch recalcs to stay under the per-request element limit (Google docs: 625 elements; for safety batch at 400 per request).
8. **Add an "Add a home pool" link on `/account`** so `/account/pools` is reachable.
9. **After each migration, run `pnpm db:generate` with a timeout and no stdin** and check it reports no drift. Fail loudly if it does.

## Progress log

Mark here as backend lands.

- [x] Plan doc copied, approved changes folded in
- [x] Baseline `pnpm db:generate` — no drift on dev
- [x] Schema + migration applied locally, no drift after (0115 + 0116)
- [x] `GOOGLE_ROUTES_API_KEY` wired in `env.ts` + `.env.example`
- [x] `services/driveTimes/*` written (types, google, fake, index, compute)
- [x] Slot engine on new `driveTimes` shape; buffer applied at read time
- [x] `/coach/drive-times` CRUD replaces `/travel-buffers` + tests updated
- [x] Shared schemas: `DriveTime`, `UpsertManualDriveTimeBody`, `AvailabilityConfig` knobs
- [x] Shared schemas: `LessonLocation.approvalStatus` + parent/approve/reject bodies
- [x] Notification category `parent_pool_added` added to coach_notifications check
- [x] `services/driveTimes/compute.ts` — matrix orchestration + persistence
- [x] Coach pool create/edit triggers recompute (fire after the tx commits)
- [x] `POST /coach/drive-times/recalculate` endpoint (serves as backfill too)
- [x] Parent `/households/me/home-pools` routes (Google-first, then tx)
- [x] Coach approve/reject on `/coach/households/:id/home-pools/:poolId` + family email
- [x] ADR 044 + `docs/legal-review.md`
- [x] Unit + integration tests green (970 api unit + 5 new driveTimes integration + 722 full integration)
- [x] Backend commits pushed through `57f5b95`
- [ ] UI: availability settings, drive-times table, approve/reject, parent `/account/pools`
- [ ] Final gates: typecheck, lint, tests, integration, web build

## Backend hand-off — what's shippable without UI

Backend is end-to-end green and committed. Jason can exercise the feature entirely through API calls in the meantime:

**Parent — add a home pool** (as the parent user):
```
POST /households/me/home-pools
Body: { name, address, city, state, zip, isDefault? }
→ 201 { pool: LessonLocation, driveMinutesToNearestSharedPool }
→ 422 address_not_routable when Google can't route
```

**Coach — approve / reject a pending pool:**
```
POST /coach/households/:id/home-pools/:poolId/approve   Body: { reason? }
POST /coach/households/:id/home-pools/:poolId/reject    Body: { reason }
```
Both enqueue the `parent_home_pool_decided` email to the family.

**Coach — tune the drive-time knobs:**
```
PATCH /coach/availability-config
Body: { maxFamilyPoolDriveMinutes?, driveTimeBufferMinutes? }
```

**Coach — drive-times CRUD:**
```
GET    /coach/drive-times
PUT    /coach/drive-times/:fromId/:toId    Body: { minutes }  (manual override)
DELETE /coach/drive-times/:fromId/:toId
POST   /coach/drive-times/recalculate      (full-matrix recompute + persist)
```

Pending parent pools show up in Jason's bell feed as `parent_pool_added` category with `status: 'pending'` in the payload. His /coach/alerts page already renders bell rows — he can click through to `/coach/families/:householdId` (which exists) and call the approve/reject endpoints via the browser dev tools until the UI ships.

## UI remaining (not committed; do in a fresh session)

1. **`apps/web/src/content/CoachAvailabilityContent/`** — add a small card (mirror `BookingNoticeCard.tsx`) with two number inputs (`maxFamilyPoolDriveMinutes`, `driveTimeBufferMinutes`), wired to the existing `updateAvailabilityConfig` server action in that folder's `actions.ts`.
2. **`apps/web/src/content/CoachPoolsContent/`** — add a drive-times section below the pool list:
   - Table: one row per directional pair across active pools; columns Pool A → Pool B | minutes | source badge (`google` / `manual` / `default`) | computed-at | "Override" button.
   - "Recalculate drive times" button that `POST /coach/drive-times/recalculate` and shows the returned cellCount.
   - Per-pool "Drive times unavailable — retry" chip when `driveTimeFailedAt` is set; click retries the single-pool recompute.
3. **`apps/web/src/content/CoachFamilyDetailContent/`** (routes under `/coach/families/[id]`) — list the family's home pools; for rows with `approvalStatus === 'pending'`, render Approve (optional reason) + Reject (required reason) buttons. Hit the endpoints above.
4. **`apps/web/src/app/account/pools/`** (new) — `/account/pools` page + content folder:
   - List this family's home pools via `GET /households/me/home-pools` (new route).
   - "Add a home pool" form (name + address) → `POST /households/me/home-pools`; show the returned status ("Active — drive time X min" or "Pending Jason's approval").
   - Rejected rows show `approvalReason` verbatim.
   - Add a link from `/account` to `/account/pools` in `AccountContent.tsx`.

## Final gates (run before the PR)

```
pnpm typecheck         # currently green
pnpm lint              # currently green
pnpm --filter api test # currently green (970 tests)
pnpm test:integration  # currently green (722 tests including the 5 new driveTimes)
pnpm --filter web build
```

## Google Cloud + API notes

**Method:** [Compute Route Matrix](https://developers.google.com/maps/documentation/routes/reference/rest/v2/TopLevel/computeRouteMatrix) on the Routes API. POST to `https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix` with `X-Goog-FieldMask: originIndex,destinationIndex,duration,condition,status`.

**Request shape:**
```json
{
  "origins":      [{ "waypoint": { "address": "123 Main St, Oakland, CA 94601" } }],
  "destinations": [{ "waypoint": { "address": "..." } }, { "waypoint": { "address": "..." } }],
  "travelMode": "DRIVE",
  "routingPreference": "TRAFFIC_AWARE",
  "departureTime": "2027-01-05T23:00:00Z"
}
```
- `departureTime` = next Tuesday 3 PM America/Los_Angeles, converted to UTC. Computed at call time.
- `TRAFFIC_AWARE` (not `TRAFFIC_AWARE_OPTIMAL` — premium pricing).
- Address waypoints: Google geocodes inline, and `condition: "ROUTE_EXISTS"` doubles as our address-validity check.
- **Batch limit:** keep each request ≤ 400 elements (origins × destinations). For > 400, split into chunks and union the results.

**Response:** stream of `{ originIndex, destinationIndex, duration: "1234s", condition, status }`. Parse `duration` (seconds), round up to the next whole minute. Store as-is (buffer applied at read time).

**Cost:** ~$5 per 1,000 elements on the "Compute Route Matrix — Traffic Aware" SKU. ~$0.19 to add one pool to a 20-pool roster (2×19 elements). ~$1.90 for a 20-pool backfill. Verify the exact SKU pricing on the Google Cloud Routes API page before shipping prod.

**Google Cloud setup (Jason):**
1. Enable **Routes API** in the same GCP project as Calendar OAuth.
2. Confirm billing account attached.
3. APIs & Services → Credentials → **Create credentials → API key**. Name: `swim-app-routes-server`. Application restrictions: **None**. API restrictions: **Routes API only**.
4. Copy to Railway → `swim-app-api` (dev + prod) → Variables → `GOOGLE_ROUTES_API_KEY`. Rotate yearly.

**Env wiring:** `GOOGLE_ROUTES_API_KEY: z.string().min(32).optional()` in `apps/api/src/lib/env.ts`. Optional everywhere (missing key on dev/prod = fallback to 30-min default). Document in `.env.example`.

## Schema changes

**1) `lesson_locations` — new columns** (no lat/lng/placeId)
```ts
approvalStatus: poolApprovalStatusEnum("approval_status").notNull().default("approved"),
approvalReason: text("approval_reason"),
driveTimeFailedAt: timestamp("drive_time_failed_at", { withTimezone: true }),
driveTimeFailedReason: text("drive_time_failed_reason"),
```
Enum `pool_approval_status` = `('approved', 'pending', 'rejected')`.
CHECK: `approval_status = 'approved'` OR `household_id IS NOT NULL` (shared pools must be approved).

**2) `pool_drive_times` — new table** (replaces `travel_buffer_overrides`)
```ts
poolDriveTimes = pgTable("pool_drive_times", {
  fromLocationId: uuid(...).references(() => lessonLocations.id, { onDelete: "cascade" }),
  toLocationId:   uuid(...).references(() => lessonLocations.id, { onDelete: "cascade" }),
  minutes: integer("minutes").notNull(),         // Google raw minutes, or manual value as entered
  source:  driveTimeSourceEnum("source").notNull(),  // 'google' | 'manual'
  computedAt: timestamp(...).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.fromLocationId, t.toLocationId] }),
  check("pool_drive_times_no_self_loop", sql`${t.fromLocationId} <> ${t.toLocationId}`),
  check("pool_drive_times_minutes_nonneg", sql`${t.minutes} >= 0`),
]);
```
Enum `drive_time_source` = `('google', 'manual')`. No stored `'default'` — missing pair → 30-min fallback in slot engine; API reports effective source as `'default'` at read time.

**3) `travel_buffer_overrides` — dropped.** Backfill its rows into `pool_drive_times` with `source='manual'` (same minutes, same createdAt as computedAt) inside the custom migration.

**4) `availability_config` — two new columns**
```ts
maxFamilyPoolDriveMinutes: integer(...).notNull().default(30),
driveTimeBufferMinutes:    integer(...).notNull().default(10),
```
CHECK: both ≥ 0.

Generate with `pnpm db:generate --custom --name=drive_times_and_parent_pools`. Edit the SQL for the backfill + drop in order. After applying, re-run `pnpm db:generate` and confirm "no schema changes".

## Server-side design

**Service folder:** `apps/api/src/services/driveTimes/`
- `types.ts` — `DriveTimeService` interface: `computeMatrix(origins: WaypointInput[], destinations: WaypointInput[]): Promise<MatrixResult[]>` and `computePair(fromId, toId, fromAddr, toAddr)`. Returns `null` on failure.
- `googleRoutes.ts` — real impl. `X-Goog-FieldMask` header. 10s timeout (match `googleCalendarClient` `withTimeout`). Chunks origin×dest when > 400 elements. Parses `duration` seconds, rounds up. Returns `null` on any non-2xx / non-`ROUTE_EXISTS` row with log + sanitized error.
- `fake.ts` — deterministic: `5 + (fnv1a(fromId + '|' + toId) % 55)` minutes, so values ∈ [5, 59]. Includes a scripted mode via `__setFakeDriveTimeOverride(from, to, result)` for tests.
- `index.ts` — factory:
  - `APP_ENV === 'local' || APP_ENV === 'test'` → fake.
  - Otherwise → if `GOOGLE_ROUTES_API_KEY` set → real; else return a null-only service (every call returns `null` — slot engine falls back to default).
  - `__setDriveTimeServiceForTests(service)` override, mirroring `stripe/client.ts:55`.

**When drive times compute:**
- Coach pool create/edit (address change), parent pool create: call Google **before** opening the transaction. On failure: parent create → 422; coach create → still writes the pool, sets `drive_time_failed_at` + reason, no drive-time rows added.
- Coach "Recalculate drive times": matrix over all active pools, batch to ≤ 400 elements, upsert `source='google'` rows (never touch `source='manual'` rows).
- Pool hidden: rows stay.
- Pool deleted / household deleted: ON DELETE CASCADE.

**Slot engine:**
- `SlotParams.travelBufferOverrides` → `SlotParams.driveTimes: { fromLocationId, toLocationId, minutes, source: 'google' | 'manual' }[]`.
- `SlotParams` gains `driveTimeBufferMinutes: number`.
- `getTravelBufferMs(from, to, driveTimes, bufferMinutes)`:
  - `from === to` → 0.
  - find pair; if `source='manual'` → `minutes`; if `source='google'` → `minutes + bufferMinutes`; missing → `DEFAULT_TRAVEL_BUFFER_MINUTES`.
  - × 60_000.
- All callers pass `driveTimeBufferMinutes` from `availabilityConfig`.

**Routes:**

Parent:
- `POST /households/me/home-pools` — body `{ name, address, city, state, zip, isDefault? }`. `requireUser` + household-owner guard. Google call first (new pool as origin to every active other, and reverse). Routability failure → 422. Success → one tx: insert pool with `approval_status = minDrive <= maxFamilyPoolDriveMinutes ? 'approved' : 'pending'`, bulk-insert `pool_drive_times` rows, insert audit rows, enqueue coach notification.
- `PATCH /households/me/home-pools/:id` — rename only (address edits deferred to v2).
- `DELETE /households/me/home-pools/:id` — same 409 if lessons reference it.

Coach:
- `POST /coach/families/:id/home-pools/:poolId/approve` — body `{ reason? }`. Flip to `approved`, audit, email family.
- `POST /coach/families/:id/home-pools/:poolId/reject` — body `{ reason }`. Flip to `rejected`, save reason, audit, email family.
- `POST /coach/pools/recalculate-drive-times` — batched matrix; audit `drive_times_recomputed`.
- `GET /coach/drive-times`, `PUT/DELETE /coach/drive-times/:from/:to` — manual CRUD. Replaces `/travel-buffers/*`.

**Resolver filters:**
- `getActiveLocationsForHousehold`: filter out `approval_status = 'rejected'` for the owning family; outside families never see other families' home pools regardless of status.
- Slot queries only consider `approval_status = 'approved'` pools.

**Notifications:** category `parent_pool_added` on `coachNotifications`, payload `{ householdId, poolId, poolName, driveMinutes, status: 'auto_approved' | 'pending' }`.

**Family emails:** approval + rejection go through the existing `lesson_email_outbox` pattern (or whatever mirrors it for non-lesson emails — if that doesn't exist, mirror the shape for this). Rejected email includes the reason verbatim.

## Shared schemas

- Rename `TravelBufferOverrideSchema` → `DriveTimeSchema` (fields: `fromLocationId, toLocationId, minutes, source: 'google'|'manual'|'default', computedAt`).
- Extend `LessonLocationSchema` with `approvalStatus`, `approvalReason`, `driveTimeFailedAt`.
- `ParentHomePoolResponseSchema` adds `status` and `driveMinutesToNearestSharedPool`.
- `ApprovePendingPoolBodySchema`, `RejectPendingPoolBodySchema`.

## Web (do not commit until Jason/Hector reviews)

- Coach availability settings page: add max-drive and buffer inputs, wired to `availabilityConfig`.
- `/coach/pools`: drive-times table (pair, minutes, effective source badge, computed-at, override action); "Recalculate drive times" button; per-pool "retry drive times" chip when `driveTimeFailedAt` set.
- `/coach/families/[id]`: Approve / Reject with reason input on pending home pools.
- `/account/pools` (new) + "Pools" section + link from `/account`: list family pools, "Add a home pool" button, show status chips.

Design tokens only. Mobile-first with `tablet:` / `desktop:`. No em dashes in copy.

## Testing

Unit (`apps/api/src/__tests__/slots.test.ts`): update to new `driveTimes` shape; algorithm unchanged.

Integration (`apps/api/src/__tests__/integration/driveTimes.integration.test.ts`):
1. Matrix saved both ways after `POST /households/me/home-pools`.
2. Fallback on failure → 30-min default for the failed pair; others unaffected.
3. Manual override wins over google.
4. Slot engine blocks a slot when real drive time doesn't fit.
5. Parent within limit → `approval_status='approved'`, notification `auto_approved`.
6. Parent beyond limit → `approval_status='pending'`, notification `pending`.
7. Cross-family: household B does NOT see household A's home pool.
8. Routability rejection → 422, no row written.

All tests inject fake via `__setDriveTimeServiceForTests` + `vi.mock`.

## ADR 044 + legal review

- `docs/decisions/044-real-drive-times-and-parent-home-pools.md`. Supersedes travel-buffer portion of ADR 029. Amends ADR 040. ~90 lines.
- `docs/legal-review.md`. One-line description, then a table seeded with the seven flows listed above.

## Verification

1. `pnpm db:generate --custom --name=drive_times_and_parent_pools`, edit SQL, `pnpm db:migrate`.
2. Re-run `pnpm db:generate` → "no schema changes".
3. `pnpm typecheck && pnpm lint`.
4. `pnpm --filter api test`.
5. `pnpm test:integration`.
6. `pnpm --filter web build`.
7. `pnpm dev`: seed shared pools + a household. Parent adds a home pool close by → active + notification. Another 60 min away → pending. From `/coach/families/:id` approve one. From `/coach/pools`, set a manual override on a pair, confirm slot engine respects it.
