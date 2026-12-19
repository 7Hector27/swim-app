# Plan: Coach batch booking (Multiple + Weekly)

**Status:** In progress
**Branch:** `fix/jason-review-round-1` (stacking)
**ADR to write:** `docs/decisions/041-coach-batch-booking.md` (not yet drafted)

## Context

`/coach/book` books one lesson at a time. Parents already have Multiple and
Weekly batch booking (ADR 030) with one transaction, one email, parent-style
flagging. Jason wants the same power on the coach side so he can book a
family's whole month, or a 6-week weekly series, in one pass.

The feature reuses the parent batch pipeline (shared schemas, slot engine,
batch candidates, outbox, `.ics` fan-out, one-transaction submit). What
changes is the coach context: no 16-hour notice, same-day allowed, lessons
go in as `approved` (not pending), coach picks `chargeType: balance | free`
for the whole batch, and the server picks pool fallbacks per-date when the
chosen shared pool is closed. Only Single mode keeps the 5 coach override
warnings; Multiple and Weekly use parent-style flagging.

Scope: coach-initiated batches for one household, one chosen pool (with
per-date server-side fallback to the household's default shared pool when
the chosen shared pool is closed). Home pool is never swapped (ADR 040).

## Design decisions (locked, see `~/.claude/plans/lucky-percolating-lamport.md`)

- Multiple + Weekly use parent-style flagging — slot conflicts are flagged
  as `unavailable` with `suggestions[]`, Jason picks another time or skips.
  Only Single retains the 5 coach override warnings.
- Server picks pool fallback per-date via `resolveDefaultPool` (shared pools
  only). Home pool never swaps. Preview marks moved picks; submit echoes
  `confirmedPoolMoves` back to the server for re-validation.
- When a pool is swapped by the fallback, **re-classify the pick against
  the RESOLVED pool** (availability, travel buffer, conflicts). The pick is
  flagged, not booked, if the fallback pool has its own conflict.
- Email subject/body use the coach's display name from `profiles`, not a
  hardcoded "Jason".
- Balance (coach rules): `chargeType: "balance"` with total > balance →
  422 `insufficient_balance` + shortfall, no writes. UI offers "Book as
  free" to flip the batch. `chargeType: "free"` writes one `free_lesson`
  ledger row per lesson (amount 0), no deduction.

## Build order

1. **Refactor first** — extract `previewBatch` / `submitBatch` into
   `apps/api/src/lib/batchBooking.ts`; parent routes delegate. Parent batch
   tests must stay green. **(commit on its own)**
2. Add coach-batch shared schemas (`CoachBatchPreview/Submit`).
3. Pool-fallback classification against the resolved pool (new behavior
   plus test).
4. Add `POST /coach/batches/preview` and `POST /coach/batches` endpoints.
5. Email: `initiatedBy: "coach"` + coach display name from profile.
6. Coach batch integration + unit tests (T1–T11 plus pool-swap-with-conflict
   test).
7. **Commit backend** (schemas + endpoints + tests + email) in one coherent
   commit before any UI work.
8. UI: mode toggle (Single / Multiple / Weekly), two new pickers, review
   sheet. Do NOT commit until Jason has clicked through it.
9. Final `pnpm typecheck && pnpm lint && pnpm test && pnpm test:integration
   && pnpm --filter web build`. Report per-package test counts; list what
   to click on phone and desktop.

## Progress

- [x] **1. Refactor** — `batchBooking.ts` with `previewBatch` + `submitBatch`,
  parent routes delegate, parent batch tests pass (29/29 integration,
  964/964 api unit). Pre-existing ADR-040 test-infra bug fixed in 3 parent
  batch test files (filter `household_id IS NULL` when picking "first active
  location" — bare `isActive=true` picked a home pool).
- [x] **2. Coach shared schemas** — `CoachBatchPreviewBodySchema`,
  `CoachBatchSubmitBodySchema`, `CoachBatchConfirmedPoolMoveSchema`,
  `CoachBatchPreviewPickSchema`, `CoachBatchPreviewResponseSchema` added
  to `packages/shared/src/schemas/booking.ts`; re-exported from index.
- [x] **3. Pool-fallback classification against resolved pool** —
  `Candidate` gained optional `resolvedLocationId` + `poolMoved`;
  `classifyBatchPick` and `suggestionsForPick` now run the slot engine +
  travel-buffer + conflict checks against each pick's resolved pool; the
  fold-in of other candidates also uses each one's own resolved pool.
- [x] **4. Coach endpoints** — `POST /coach/batches/preview` and
  `POST /coach/batches` in `coachBatches.ts`. `submitBatch` extended with
  optional `coach?: CoachBatchSubmitOptions` (chargeType, resolver,
  confirmedPoolMoves drift check, coach-attribution email payload); a
  separate `previewCoachBatch` exposes per-pick priceCents +
  resolvedLocationId + poolMoved and household balance so Review can show
  the running total and flip to free-lesson.
- [x] **5. Coach display name in email** — `BatchEmailPayload` gained
  `initiatedBy` + `coachFirstName`; `sender.ts buildBatchSubject` uses
  the coach's actual first name (null falls back to "Jason" so pre-coach
  parent batches keep rendering). Coach batch outbox payload now sets
  both fields.
- [x] **6. Coach backend tests** — 8 integration tests in
  `coachBatchBooking.integration.test.ts`: baseline 3-pick submit,
  chargeType=free, insufficient balance, pool fallback swap, pool
  fallback where the fallback pool has a conflict at that time (pick
  flagged, not booked), home pool never swapped, 16-hour notice
  bypassed, non-coach 403. 37/37 batch integration tests pass
  (parent 29 + coach 8); 964/964 api unit tests pass.
- [x] **7. Commit backend**
- [ ] 8. UI (mode toggle, pickers, review sheet). **Do not commit until
  Jason clicks through on phone + desktop.**
- [ ] 9. Final checks: typecheck, lint, all tests, web build, click list.

## Files touched so far

- `apps/api/src/lib/batchBooking.ts` — new
- `apps/api/src/routes/lessons.ts` — parent batch routes now delegate
- `apps/api/src/__tests__/integration/parentBatchBooking*.integration.test.ts`
  — 3 files: filter `household_id IS NULL` when picking a shared pool
