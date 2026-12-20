# 041 — Coach batch booking (Multiple + Weekly)

**Date:** 2026-12-19
**Status:** Accepted
**Extends:** ADR 029 (coach booking), ADR 030 (parent batch booking)
**Related:** `apps/api/src/lib/batchBooking.ts`, `apps/api/src/routes/coachBatches.ts`, `docs/plans/coach-batch-booking.md`

## Context

`/coach/book` books one lesson at a time. Parents already have Multiple and Weekly batch booking from ADR 030 — one transaction, one summary email with a grouped `.ics`, parent-style flagging on conflicts. Jason routinely wants the same power on the coach side so he can book a family's whole month, or a 6-week weekly series, in one submission.

The feature is a superset of the single-lesson coach booking: the lesson-level rules in ADR 029 (approved immediately, no 16-hour notice, trust at the pool, audit row per lesson) still apply. The batch-level mechanics are a superset of ADR 030 (one household, one pool, per-pick duration and swimmers, all-or-nothing transaction, advisory day locks, one email, one `.ics` carrying N `VEVENT`s). The job is to graft the two behaviors onto one pipeline rather than fork the parent batch code.

Four constraints shape the design:

- A coach batch at the 5-warnings-per-pick ergonomic from ADR 029 doesn't scale. Twenty picks with up to five custom-time warnings each is forty to a hundred modal clicks. The signal they carry is the same signal parent-style "unavailable + suggestions[]" already carries.
- Jason picks one pool for the batch, but some of those dates may land inside a one-off or yearly closure at that pool. He shouldn't have to re-pick a pool per date; the server should route to the next-priority shared pool on the closed dates.
- Charge decisions are per-batch, not per-pick. "Charge the family's balance for this series" and "comp the whole series" are the two real buttons; a per-pick toggle is noise and splits one reconciliation into N.
- The parent batch pipeline must stay intact — its tests are the contract for the shared primitives.

## Decision

### 1. Extract the parent pipeline, don't fork it

`apps/api/src/lib/batchBooking.ts` owns `previewBatch` and `submitBatch`. The parent `POST /lessons/batch/preview` and `POST /lessons/batch` routes delegate to these functions. Coach batch endpoints call the same primitives through a `coach?: CoachBatchSubmitOptions` knob that flips the parent defaults where ADR 029 requires it.

Shared primitives include the advisory day locks (one per unique LA calendar day in the batch, acquired in sorted order to avoid deadlocks against concurrent single-lesson writes), the slot classification pass, the per-pick travel-buffer and daily-cap checks, the all-or-nothing transaction, the booking batches row with `weekly_pattern` jsonb for history, and the one-email + one-`.ics`-with-N-VEVENTs fan-out from ADR 030.

### 2. Coach-only endpoints

| Method | Path | Behavior |
|---|---|---|
| POST | `/coach/batches/preview` | Classify picks against the chosen pool with coach-rule knobs applied. Returns per-pick `priceCents`, `resolvedLocationId`, `poolMoved`, and the household balance. |
| POST | `/coach/batches` | Submit. One transaction, one audit row per lesson, one outbox row for the batch. |
| GET | `/coach/batches/:id` | Fetch a coach-initiated batch (schedule and detail screens). |

Non-coach callers get 403 from `requireCoach`.

### 3. Coach rules on the pipeline

The batch pipeline flips four parent defaults when `coach` is present on the submit options:

- **No 16-hour notice.** `skipMinAdvance: true` short-circuits the parent-side minimum-advance filter per ADR 029.
- **Lessons insert as `approved`, not `pending`.** `lessonStatus: 'approved'` + `approved_by = <coach profile id>` + `approved_at = now()` on each row. `expires_at` stays null. `requested_by = <coach profile id>`.
- **One `household_audit_log` row per lesson in the same transaction**, `action = 'lesson_booked_by_coach'`, `payload = { lessonId, locationId, startsAt, durationMinutes, swimmerIds, override: null }`. `override` is always null on a batch — Multiple and Weekly use flagging, not the single-flow override object.
- **Email initiatedBy = coach.** `BatchEmailPayload.initiatedBy` plus `BatchEmailPayload.coachFirstName` (resolved from `profiles.firstName`). The subject line uses the coach's actual first name; null falls back to "Jason" so pre-coach parent batches keep rendering.

### 4. Parent-style flagging, not override warnings

Multiple and Weekly classify each pick as one of the parent batch states (`available`, `unavailable`, `not_open_yet`, `conflict`, …) and attach `suggestions[]` for `unavailable` picks. Jason skips or moves the pick; there is no per-pick override checkbox. The single-flow (`POST /coach/lessons`) keeps the five ADR 029 override warnings.

The reasoning is purely ergonomic. The information surfaced by flagging is the same information the warnings carry, but the resolution action — "pick a different time or drop this one" — scales linearly instead of quadratically with batch size.

### 5. Per-date pool fallback through the resolver

The chosen pool may be closed (one-off or yearly) on some of the batch dates. The server runs `resolveDefaultPool({ pools, oneOffClosures, yearlyClosures, forDateLA })` per-pick when the chosen pool is closed on that date and marks the pick with `resolvedLocationId` + `poolMoved: true`. The resolver's shared-pools-only filter from ADR 042 means the fallback can never route a coach-booked lesson to another family's home pool.

**Home pools never swap.** When the chosen pool is a home pool, there is no fallback; a closure on that date surfaces as `unavailable` and Jason either skips the pick or asks the family to pick a different date. This matches ADR 040's rule that home pools have no closures in the first place — the fallback is a shared-pool construct.

**Re-classify against the resolved pool, not the chosen pool.** When a pick falls into the fallback, the slot classification + travel-buffer + conflict checks re-run against the resolved pool. If the fallback pool has its own conflict at that time, the pick is flagged (`unavailable`), not booked. Other picks in the batch continue to fold their own travel buffers against each pick's own resolved pool.

Preview returns the resolved pool on each pick; the UI Review Sheet shows "Pool: Egret → Swallows (closed this day)" so Jason sees the move before submit. The submit body carries `confirmedPoolMoves: CoachBatchConfirmedPoolMove[]` so the server can re-validate that the client's view of the moves matches the server's current view — a stale client picks up a 422 on a moved-moves drift and re-fetches preview.

### 6. One `chargeType` per batch

`CoachBatchSubmitBody.chargeType: 'balance' | 'free'`.

- **`balance`** charges the sum of per-pick `priceForLesson(durationMinutes, swimmerCount)` from the household's balance. If the batch total exceeds balance, the submit returns 422 `insufficient_balance` with the shortfall, and no rows are written. The UI's "Book as free" toggle flips `chargeType` to `free` and re-submits.
- **`free`** writes one `free_lesson` ledger marker per lesson (amount 0), no deduction. The audit row still lands per lesson.

Per-pick mixed charge types (half free, half paid) are not supported on purpose — the batch is one unit of reconciliation and the parent's statement is cleaner when a batch is uniformly one or the other.

### 7. Shared schemas

`packages/shared/src/schemas/booking.ts` gains:

- `CoachBatchPreviewBodySchema`
- `CoachBatchSubmitBodySchema` with `chargeType`, `confirmedPoolMoves`, `coachAcknowledgedFallback`
- `CoachBatchConfirmedPoolMoveSchema` (`{ pickIndex, locationId }`)
- `CoachBatchPreviewPickSchema` (adds `resolvedLocationId`, `poolMoved`, `priceCents` on top of the parent preview pick)
- `CoachBatchPreviewResponseSchema` (adds `householdBalanceCents`, `totalPriceCents` on top of the parent preview response)

All re-exported from `packages/shared/src/index.ts`.

## Consequences

- The batch pipeline is now one shared module. ADR 030's rules (one-household-one-pool batches, per-pick duration + swimmers, advisory day locks, O(1) email cost) apply to both parent and coach batches — any change there needs to clear both suites.
- Two new coach routes + three new schemas. Payments integration (ADR 036 Phase 4) gains the `free_lesson` marker per lesson on `chargeType: 'free'`; `balance` reuses the same deduction path as parent batches.
- Email surface: `BatchEmailPayload` gained `initiatedBy` (parent | coach) and `coachFirstName`. Coach-initiated batches render "Jason booked 6 lessons for you" where parent-initiated ones render "6 lessons booked" per ADR 030.
- Audit: each lesson in a coach batch writes a `lesson_booked_by_coach` row with `override: null`. The single-flow (ADR 029) stays the same.
- Home pools don't appear in the fallback. Closures on home pools are already rejected by the closure routes (ADR 040 + ADR 042) so this path can never arise naturally; the home-pool short-circuit in the resolver (ADR 040) is specific to the parent's own booking flow.

## Rollout

- UI (mode toggle, Multiple picker, Weekly picker, Review Sheet) ships behind the mode toggle on `/coach/book` with Single as the default. Single-flow behavior is unchanged, so partial rollout is the safe default.
- No data migration. Existing coach-booked lessons are already single-flow; batches only exist going forward.

## Alternatives considered

- **Fork the parent batch code into a coach-specific module.** Rejected: two copies of the advisory-lock + outbox + `.ics` fan-out would drift. The parent batch tests are the contract for the shared primitives and should remain the regression gate for both.
- **Per-pick `chargeType`.** Rejected: batch ergonomics want one toggle and per-pick mixing is a reconciliation footgun. Jason can split a batch into two batches if he really needs half free and half paid.
- **Keep the five coach override warnings on Multiple / Weekly.** Rejected: five modals per pick times twenty picks is unusable. Parent-style flagging surfaces the same information with one action per flagged pick.
- **Let the client pick the fallback pool.** Rejected: the resolver is server-side policy (ADR 042) and the client should not be able to route around it. The `confirmedPoolMoves` echo is the drift-check, not a client-side choice.
