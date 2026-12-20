# 040 — Household home pools (multi-pool, coach-managed, Jason's GCal full-address)

**Date:** 2026-12-18
**Status:** Accepted
**Related:** ADR 027 (amended below), `apps/api/src/routes/coachHomePools.ts`, `apps/api/src/db/migrations/0111_fancy_mulholland_black.sql`, `packages/shared/src/lib/resolveDefaultPool.ts`

## Context

Some families don't swim at a shared named pool. Shaan trains at the Altair community pool every week; Berlin sometimes swims at Raven Creek. The schema has carried a nullable `lesson_locations.household_id` since the start, but the model was single-pool-per-family (the parent-facing `PUT /households/mine/home-pool` deactivated any prior row and inserted one named "Home pool") and the resolver skipped all home pools entirely. There was no way to express "this family has two possible home pools, prefer this one by default" and no way for Jason to manage them from the family page — parents had to self-serve.

The feature also needs the resolver to preselect a family's default home pool over the shared top-priority pool, and Google Calendar events for home-pool lessons need Jason's full address (not the city-only mask ADR 027 defined), so the "View map" link in his coach calendar is useful.

## Decision

### 1. Multiple home pools per family

`lesson_locations` already carries `household_id` as a nullable FK; stop treating it as "at most one active per household." A family has as many rows as Jason needs. Shared pools stay `household_id IS NULL`.

### 2. Coach manages home pools from the family page

New router at `apps/api/src/routes/coachHomePools.ts`:

| Method | Path | Behavior |
|---|---|---|
| GET | `/coach/households/:id/home-pools` | List (active + hidden), ordered by `(is_active DESC, created_at ASC)`. |
| POST | `/coach/households/:id/home-pools` | Create. `isDefault: true` flips the previous default off in the same transaction. |
| PATCH | `/coach/households/:id/home-pools/:poolId` | Edit name / address / `isDefault`. Validates ownership via `WHERE household_id = :id`. `isActive` is **not** accepted here (hide/unhide live on dedicated routes so the blocking-lesson check can't be bypassed). |
| POST | `/coach/households/:id/home-pools/:poolId/unhide` | Flips `is_active` back to true. Idempotent. |
| DELETE | `/coach/households/:id/home-pools/:poolId` | Soft-delete (hide). Rejects with 409 `home_pool_hide_blocked` + a lesson list when upcoming lessons exist. **No auto-move** — home pools have no natural replacement; Jason reschedules each lesson by hand. |

Every mutation wraps in `db.transaction` and writes a `household_audit_log` row inside the same transaction (CLAUDE.md rule).

Parent write endpoints (`PUT /households/mine/home-pool`, `DELETE /households/mine/home-pool`) are **retired**. Parents keep **read access** through `GET /locations`, which still returns their own family's home pools alongside shared pools.

### 3. Default home pool flag

New boolean column `lesson_locations.is_default_home_pool` (migration 0111). Protected by:

- A `CHECK` constraint: `NOT is_default_home_pool OR household_id IS NOT NULL` — shared pools cannot carry the flag.
- A partial unique index on `(household_id) WHERE is_default_home_pool AND is_active` — at most one active default per household.

`LessonLocationSchema` surfaces the flag on every pool payload. Parents never flip it; Jason flips it via PATCH or by passing `isDefault: true` on POST.

### 4. Resolver precedence

`resolveDefaultPool` (packages/shared) now runs a short-circuit scan **before** the shared-pool fallback:

1. If the input contains an active home pool with `isDefaultHomePool === true`, return its id.
2. Otherwise run the existing shared-pool filter (isHomePool false, isActive true, not closed on the date, sort by `(priority, createdAt)`).

Home pools have no closures (the closure routes reject rows with a non-null `household_id`), so the short-circuit needs no date math.

**Safety invariant for shared-pool-only flows:** auto-move and any other code path that resolves "which shared pool next?" MUST pass only shared pools (`household_id IS NULL`) to the resolver. The engine already does — `poolAutoMove.ts:232` filters with `isNull(lessonLocations.householdId)`. The resolver's new branch can therefore never route a lesson away from Family B's shared-pool lesson to Family A's home pool. Integration test covers the regression.

### 5. Google Calendar full address (supersedes ADR 027)

`formatLocation()` in `googleCalendarSync.ts` now returns `"<name>, <address>, <city>, <state> <zip>"` for home pools, matching the shared-pool format. Jason authorized the disclosure on his own dedicated Axiom calendar; no external sharing of the event is in scope, and the "View map" link is a meaningful coach-day navigation win.

### 6. Parents stay read-only

The change deliberately makes home pools a coach-managed object. Reasons:

- The address is sensitive. A coach-maintained list gives Jason control over what's in the system and what's not, instead of each household typing something that may or may not be the right pool.
- Default-pool semantics are coach-facing policy; a parent setting their own default could surprise Jason during booking.
- One system of record. The previous parent-managed state had `GET /locations` returning the parent's own home pool, but no coach surface to confirm or edit it — the data was live but invisible to the system of record.

Family A's parent still **sees** their home pools in the booking picker (their own flow preselects the default, if set). Family B's parent never sees Family A's pools.

## Consequences

- New Drizzle migration 0111 adds the column + check + partial unique index.
- Retires two parent routes; retires `SetHomePoolBodySchema` export. New Zod schemas: `CreateHomePoolBodySchema`, `PatchHomePoolBodySchema`, `HomePoolHideBlockedBodySchema`.
- Resolver callers that previously filtered home pools out now thread them in (safe — the resolver still ignores non-default home pools in its shared fallback). Shared-pool-only callers (auto-move, `/coach/pools` admin, `/coach/book` server page, availability PoolsCard) continue to pass only shared pools.
- ADR 027 is amended (see below) to point at this ADR for the home-pool address disclosure rule.

## Rollout

- Pre-existing parent-created home pools remain active for their household. None carry the default flag (the column lands as `false`) — Jason flips it manually when he wants a default per family.
- Named "Home pool" (the auto-generated label from the retired PUT handler) stays as-is until Jason edits the pool's name. The UI treats the name as the display string and shows a "Home pool" badge beside it in the picker so the two identities don't collide.

## Alternatives considered

- **Store the default flag on `households` as a nullable FK to a pool id.** Rejected: the pool row is the natural home for a flag about the pool, and the partial unique index makes the invariant enforceable at the DB level. A FK on households would need either a trigger or application-level guard to keep the pool it points at aligned with the household it belongs to.
- **Keep parent self-service alongside coach management.** Rejected: two systems of record for the same row leads to drift. Simpler to have Jason own the data, which also matches the fact that he collects pool details from parents conversationally anyway.
- **Leave ADR 027's address masking in place for GCal.** Rejected: on Jason's own calendar the "View map" link is a legitimate coach convenience. No external sharing is in scope and the risk framing in ADR 027 was about third-party disclosure, not coach disclosure. Amendment captured below.
