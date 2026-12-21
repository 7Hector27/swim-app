# Pricing update plan

Branch: `feature/pricing-update`. Approved by Hector 2026-12-19.

> Source plan: `C:\Users\Hector\.claude\plans\frolicking-munching-crab.md`.
> Hector's merged change list and the progress log live below. This doc is the
> canonical in-tree copy so the plan survives a context clear.

## Hector's final change list (overrides on the base plan)

1. Balance card "See what this covers": show 60, 45 and 30 min for every group size. Don't hide lengths parents can't book — they're estimates.
2. Labels say "private" for 1 and "2-kid", "3-kid", "4-kid" for 2/3/4. Not "sibling", not "semi-private".
3. When `always_charge_one_kid_rate` is on, the effective usual group is 1 everywhere it matters for money: package row shown, package checkout validation, hours line on the balance card. Test.
4. Default `usual_group_size` = active swimmers capped at 3, or at 4 only when `allow_four_kid_lessons` is on (unless the coach set `usual_group_size`). Test that a 4-swimmer family without the 4-kid OK can still buy the 3-kid package.
5. Parent reschedule: the length-for-group check only applies when the duration changes. A time-only move of an existing lesson that predates the new rules (e.g. a 2-kid 30 min) is allowed. Test.
6. No em dashes anywhere in new copy. Example replacement: "4 swimmers by arrangement. Ask your coach."
7. After each migration, check `pnpm db:generate` reports no drift. Timeout. No stdin.

Length-for-group rule (confirmed answer to D1):
```
1 kid  → 30, 45, 60
2 kids → 45, 60
3 kids → 60
4 kids → 60   (gated on allow_four_kid_lessons)
```
Parent booking enforces this. Coach booking ignores it. Lives in shared pricing as `LENGTHS_ALLOWED_BY_GROUP` + `isParentBookableLength(duration, swimmerCount)`.

Work-rule notes from Hector:
- Backend commits as we go.
- UI not committed until he reviews.
- If context gets heavy, update this file and commit backend before stopping.
- At the end: run typecheck, lint, related tests, integration tests for booking and payments, web build. Then give him a phone + desktop click list.

## Context (from the approved plan)

Jason reset the rate card. We're moving from the current three-tier sibling discount (1=$120, 2=$180, 3=$198, 4=$216 per hour) to a new ladder (1=$120, 2=$160, 3=$216, 4=$288) where every quarter-hour lands on a whole dollar, there's no $148.50 edge case, and the model reads as a cleaner multiplier per swimmer. Two per-family billing rules come in with it: a toggle that forces the 1-kid rate for families like the Wans, and a toggle that gates 4-kid bookings (Jason's explicit OK). The "usual group size" driven off the family's active-swimmer count becomes the lens parents see packages and balance-coverage through. Coach booking stays unconstrained for length and group; parent booking gets length constraints by group size. Packages keep the same 10%/20% discounts, so the dollar amounts update automatically through the shared formula. The one real risk is old lessons: cancels, no-show undos and reschedules must not silently re-price them against the new card.

User-confirmed choices:
- Re-price basis: derive from stored charge (pro-rate on duration change; mirror the refund amount on no-show undo).
- 1-kid-rate override applies on coach-booked lessons too.
- New ledger entry type is `legacy_hours_import`.

## New rate card

| kids | 30 min | 45 min | 60 min | 10-hr credit / price | 20-hr credit / price |
|------|--------|--------|--------|----------------------|----------------------|
| 1    | 6000   | 9000   | 12000  | 120000 / 108000      | 240000 / 192000      |
| 2    | 8000   | 12000  | 16000  | 160000 / 144000      | 320000 / 256000      |
| 3    | 10800  | 16200  | 21600  | 216000 / 194400      | 432000 / 345600      |
| 4    | 14400  | 21600  | 28800  | 288000 / 259200      | 576000 / 460800      |

## Phases

### Phase 0 — ADR 043
`docs/decisions/043-pricing-model.md` covers: new rate card + per-minute formula, length-for-group parent-only rule, three toggles (`usual_group_size`, `allow_four_kid_lessons`, `always_charge_one_kid_rate`), re-pricing rule (cancel unchanged; no-show undo mirrors refund magnitude; reschedule pro-rates `oldAmount × newDur / oldDur`), packages derived from rate card and gated on effective group, legacy-package import via new `legacy_hours_import` ledger entry type at 12000 cents/hour, slot grid already 15-minute, amendments to ADRs 036/029/030/041.

### Phase 1 — Shared pricing module
- Replace `HOURLY_RATE_CENTS` → `{ 1: 12_000, 2: 16_000, 3: 21_600, 4: 28_800 }`.
- Update leading comment block (remove sibling-rate-ladder preamble; remove half-dollar line).
- Keep existing signatures (`priceForLesson`, `hourlyRateCents`, `packagePrice`, `approximatePrivateHours`).
- Add `LENGTHS_ALLOWED_BY_GROUP = { 1: [30,45,60], 2: [45,60], 3: [60], 4: [60] }` with the 4-kid flag note.
- Add `isParentBookableLength(duration, swimmerCount): boolean`.
- Rewrite `pricing.test.ts`: 12 `priceForLesson` cases, 8 `packagePrice` cases, keep `credit = price + bonus` + discount-ratio invariants, drop half-dollar test, add whole-dollar check, add `isParentBookableLength` block.
- Update `priceDisplayParity.test.ts` (apps/web) with the new expected display strings.

### Phase 2 — DB schema + shared schemas
**DB (Drizzle, two migrations):**
- Standard migration: three new household columns (done in commit d1df222 — migration 0112).
- Custom migration (`db:generate --custom`): `ALTER TYPE balance_entry_type ADD VALUE 'legacy_hours_import';`. PG 12+ accepts this inside a transaction; the follow-up migration that uses the value in CHECK constraints must cast the column to text (`entry_type::text = 'legacy_hours_import'`) because drizzle's runtime migrator wraps all pending migrations in one tx and PG refuses to resolve the new enum label there — see ADR 045.

**Shared schemas:**
- `BalanceEntryTypeSchema` gets `"legacy_hours_import"`.
- New `packages/shared/src/schemas/households.ts` (billing):
  - `CoachUpdateHouseholdBillingBodySchema` — optional `usualGroupSize` (1-4 or null to clear), `allowFourKidLessons`, `alwaysChargeOneKidRate`.
  - `CoachLegacyHoursImportBodySchema` — `hours` (positive, max 200), optional `note` (≤500 chars).
  - `HouseholdBillingSummarySchema` — `usualGroupSize` nullable, `effectiveUsualGroupSize`, `allowFourKidLessons`, `alwaysChargeOneKidRate`, `activeSwimmerCount`.
- `CreateLessonBodySchema` gets a `.superRefine` with `isParentBookableLength`, returning `invalid_length_for_group_size`.
- Parent `BatchPickSchema` gets the same refinement.
- Coach create/batch schemas stay unconstrained on length-per-group.

### Phase 3 — API handlers

**Parent POST /lessons (`apps/api/src/routes/lessons.ts`, around line 779):**
- Load household (with the three new columns) inside the balance-locking tx.
- `rawCount = lesson_swimmers.length`; `effectiveCount = household.alwaysChargeOneKidRate ? 1 : rawCount`.
- Reject `rawCount === 4 && !allowFourKidLessons` → 422 `four_kid_lessons_not_allowed`.
- Price = `priceForLesson(durationMinutes, effectiveCount)`.

**Coach POST /coach/lessons (`apps/api/src/routes/coachLessons.ts`):**
- Same `effectiveCount` rule. No 4-kid gate (coach can always book 4).

**Reschedule — duration change (`lessons.ts`, lines 1992-2061):**
- Replace `priceForLesson(newDur, swimmerCount)` with pro-ration from the outstanding charge:
  `newPriceCents = Math.round(|outstanding.amountCents| × newDur / oldDur)`.
- Insufficient-balance check uses the pro-rated value.
- Add parent-only length-for-group refinement — reject with 422 `invalid_length_for_group_size` when duration changes to a shape disallowed for the current `lesson_swimmers.length`. Grandfather time-only moves.

**No-show undo recharge (`coachLessons.ts`, lines 1395-1497):**
- Fetch the matching `refund_to_balance` row's amount for this lesson (partial UNIQUE on `refund_of_ledger_id`), use its magnitude as `recharge`. Balance check unchanged. Fallback to `priceForLesson` only when no refund row exists.

**Package checkout + top-up (`services/stripe/checkout.ts`):**
- Package: existing `effectiveUsualGroupSize` check (landed commit 93185d6). Add explicit 4-kid gate against `allowFourKidLessons` so the error surfaces separately from a generic "group mismatch".
- Top-up: apply the same `effectiveCount` for pricing and the 4-kid gate. Keeps a parent who turned on `always_charge_one_kid_rate` from accidentally funding at the wrong rate.

**Coach endpoints (`apps/api/src/routes/coachHouseholds.ts` or new file):**
- `PATCH /coach/households/:id/billing` → applies `CoachUpdateHouseholdBillingBodySchema`. One audit-log row per changed field in the same tx. Returns `HouseholdBillingSummary`.
- `POST /coach/households/:id/balance/legacy-hours` → applies `CoachLegacyHoursImportBodySchema`. In one tx: `amountCents = Math.round(hours * 12000)`; insert `legacy_hours_import` ledger row (positive amount, actor = coach, reason = note); insert `householdAuditLog` row. Returns `{ ledgerId, amountCents, newBalanceCents }`.
- Balance-history displayType for `legacy_hours_import`: `"Old-package hours · N hrs"` (N = amount_cents / 12000, half-hour precision).

**GET /me/balance (`routes/payments.ts`):**
- Load household + active-swimmer count.
- Compute `effectiveUsualGroupSize`.
- Return it + the "hours at effective group rate" (floored to half-hour). Either extend `approximatePrivateHours` with an optional `hourlyRateCents` arg, or add `approximateHoursAtRate(balance, hourly)`.

### Phase 4 — Web: family detail page (coach) — UI
- "Billing settings" card on `CoachFamilyDetailContent`: usual group size dropdown (1-4 + Auto), toggles for allow-4-kid and always-1-kid. Save → `PATCH /coach/households/:id/billing`.
- "Add old-package hours" action: modal with `hours` (0.25 step) + optional `note`; preview "N hrs × $120 = $X"; submit → `POST /coach/households/:id/balance/legacy-hours`.
- Server page fetches `HouseholdBillingSummary` and passes down.

### Phase 5 — Web: parent surfaces — UI
- Balance card hours line: "≈ N hours of {groupLabel} lessons" using new labels ("private" / "2-kid" / "3-kid" / "4-kid").
- Collapsed "See what this covers" row: group-size dropdown (1..4, 4 hidden when flag off, default = effective group). Below: "about N lessons" for every allowed duration at that group. Per Hector's rule 1: show 30/45/60 for every group even if parent can't book — they're estimates, not booking links.
- `CalendarConfigRow`: `allowedLengths` set gates duration chips; hint under row: "With 2 swimmers you can book 45 or 60 min." / "3 or 4 swimmers: 60 min only." / "4 swimmers available by arrangement. Ask us."
- Weekly/Multiple pick list reuses the same helper per-pick.

### Phase 6 — Public copy
- `faqPricing.ts`: no edit (derives from shared).
- `faqItems.tsx`: add "How long is a lesson?" row with the length table copy.
- `RefundPolicyContent.tsx`: scan + update any hardcoded prices.
- Email templates: grep to confirm no hardcoded prices.

### Phase 7 — Re-pricing summary
| Flow | Today | Proposed |
|------|-------|----------|
| Cancel refund | Reads stored, flips sign. | Unchanged. |
| No-show undo recharge | Calls `priceForLesson` at current rates. | Mirror the magnitude of the matching `refund_to_balance` row. |
| Reschedule (time/location only) | No ledger touch. | Unchanged. |
| Reschedule (duration change) | Refund + charge at current `priceForLesson(newDur)`. | Refund + charge at `round(oldAmount × newDur / oldDur)`. |
| Parent length-for-group gate | Not enforced. | Enforced in Zod + handler + UI. Coach bypasses. |
| 4-kid gate | Not enforced. | Server check against `household.allowFourKidLessons`, parent-only. |
| 1-kid-rate override | n/a | `effectiveCount = alwaysChargeOneKidRate ? 1 : rawCount` at every charge site. |

### Phase 8 — Tests
See the base plan for specifics. Highlights: parent 2-kid 30 → 422; parent 4-kid gating; `alwaysChargeOneKidRate` case; reschedule pro-rate preserves pre-cutover rate; no-show undo mirrors stored refund (survives rate-card change); coach bypass cases; legacy-hours import inserts ledger+audit; package checkout mismatch; `priceDisplayParity` updated.

### Phase 9 — Verification
1. `pnpm db:test:up` + `pnpm db:test:migrate`.
2. `pnpm db:generate` — exactly the expected migrations landed, no drift after.
3. `pnpm --filter @swim-app/shared test`.
4. `pnpm --filter api test`.
5. `pnpm test:integration` (full suite).
6. `pnpm --filter web test`.
7. `pnpm typecheck` + `pnpm lint`.
8. `pnpm dev` manual QA on phone + desktop.

## Risks and callouts
- **Pro-rated reschedule arithmetic.** `Math.round(oldCents × newDur / oldDur)` is exact for every new-card combo. Old-card exact for every combo except the $148.50 one (3-kid × 45), which pro-rates to $99 or $198 — both whole cents. Round is a safety net.
- **`approximatePrivateHours` signature.** Adding an optional `hourlyRateCents` arg stays backwards-compatible. One live caller (`routes/payments.ts`).
- **Package group lock-in.** Server-side mismatch returns 422; the UI must only offer the family's own tile.
- **Enum migration ordering.** Drizzle's runtime migrator wraps all pending migrations in one transaction. PG 12+ allows `ALTER TYPE … ADD VALUE` inside a tx but refuses to resolve the new enum label in the same tx unless the type was CREATEd there. Any CHECK or query in a follow-up migration that references the new value must cast to `::text` (see ADR 045).
- **Active-swimmer count sourcing.** Reuse `swimmers.household_id = :id AND archived_at IS NULL`.
- **ADR 038 coach-created swimmers.** Lesson's `swimmerCount` at book-time is the source of truth.

## Critical files (checklist)

Shared pricing (edits):
- `packages/shared/src/lib/pricing.ts`
- `packages/shared/src/__tests__/pricing.test.ts`
- `packages/shared/src/schemas/payments.ts`
- `packages/shared/src/schemas/booking.ts`
- `packages/shared/src/schemas/households.ts` (new file for billing schemas — keep separate from existing households schemas)
- `packages/shared/src/index.ts`

DB:
- `apps/api/src/db/schema.ts`
- `apps/api/src/db/migrations/0112_*.sql` (DONE)
- `apps/api/src/db/migrations/00XX_balance_entry_type_legacy_hours_import.sql` (custom)

API handlers:
- `apps/api/src/routes/lessons.ts` (parent charge; reschedule pro-rate + length-for-group)
- `apps/api/src/routes/coachLessons.ts` (coach charge + no-show undo refund-mirror)
- `apps/api/src/routes/coachHouseholds.ts` (billing PATCH + legacy-hours POST)
- `apps/api/src/routes/payments.ts` (GET /me/balance returns effectiveUsualGroupSize; checkout 4-kid gate + topup effectiveCount)
- `apps/api/src/services/stripe/checkout.ts`
- `apps/api/src/services/balance/ledger.ts` (new entry-type shape)
- `apps/api/src/lib/householdPricing.ts` (DONE — shared loader)

Web (edits):
- `apps/web/src/content/CoachFamilyDetailContent/CoachFamilyDetailContent.tsx`
- `apps/web/src/content/CoachFamilyDetailContent/actions.ts`
- `apps/web/src/app/coach/families/[id]/page.tsx`
- `apps/web/src/content/AccountBalanceContent/AccountBalanceContent.tsx`
- `apps/web/src/content/AccountBalanceContent/formatters.ts`
- `apps/web/src/content/BookCalendarContent/CalendarConfigRow.tsx` (+ multi/weekly pickers)
- `apps/web/src/content/HomepageContent/faqItems.tsx`

Docs:
- `docs/decisions/043-pricing-model.md` (new)

## Progress log

- 2026-12-19: Local pricing-update plan written (change list only).
- 2026-12-19: Phase A landed (commit d1df222). Migration 0112 adds the three household columns, applied locally, no drift.
- 2026-12-19: Phase B landed (commit 0fda227). `effectiveUsualGroupSize`, `lessonsCoveredBy`, 2-kid labels. Shared suite 368/368.
- 2026-12-19: Phase C landed (commit 93185d6). Package checkout group validation + 6 new integration cases; 704/704 integration tests pass.
- 2026-12-19: Full plan loaded from `C:\Users\Hector\.claude\plans\frolicking-munching-crab.md`; D1 answered (fixed length-for-group table). Restarting backend plan from Phase 0 (ADR) through Phase 3 (API), then UI.
- 2026-12-19: Plan merged into in-tree doc (commit e0806e4).
- 2026-12-19: Phase 0 + Phase 1 landed (commit 1599a9a). ADR 043 written. New rate card active: `HOURLY_RATE_CENTS = { 1: 12_000, 2: 16_000, 3: 21_600, 4: 28_800 }`. `LENGTHS_ALLOWED_BY_GROUP` + `isParentBookableLength` exported. Pricing tests rewritten. `priceDisplayParity.test.ts` updated. Shared 382/382, web 1915/1915, api 968/968.
- 2026-12-19: Phase 2 landed (commit 77629dd). Migration 0113 adds `legacy_hours_import` to the enum. New household-billing shared schemas (`CoachUpdateHouseholdBillingBody`, `HouseholdBillingSummary`, `CoachLegacyHoursImportBody/Response`). `CreateLessonBodySchema` + parent `BatchPickSchema` superRefines for the length-for-group rule. Balance display helpers handle the new row type.
- 2026-12-19: Phase 3a-d + 3f landed (commit ddba04d). Parent POST /lessons loads household flags in-tx and enforces 4-kid gate + always-1 collapse. Coach POST /coach/lessons applies always-1 collapse (no 4-kid gate). Parent reschedule pro-rates from stored charge; parent length-for-group check runs only when duration changes. No-show undo mirrors the refund magnitude. GET /me/balance and the coach sibling now return `effectiveUsualGroupSize`, `alwaysChargeOneKidRate`, `allowFourKidLessons`; `approximatePrivateHours` uses the effective-group rate.
- 2026-12-19: Phase 3e + 3g landed (commit dcbace5). Migration 0114 relaxes two ledger CHECKs for the new entry type. `applyLedgerEntry` + audit action keys gain `legacy_hours_import`. Coach endpoints: GET `/coach/households/:id/billing`, PATCH `/coach/households/:id/billing` (per-field audit), POST `/coach/households/:id/balance/legacy-hours`. Checkout service: 4-kid gate + always-1 collapse for both package and top-up.
- **Backend complete.** 8 commits on branch. Running the integration suite to catch any fixture drift from the rate-card change.

## Backend commit trail (feature/pricing-update, in order)

1. `d1df222` — migration 0112: household columns.
2. `0fda227` — shared `effectiveUsualGroupSize` + `lessonsCoveredBy` + 2-kid labels.
3. `93185d6` — package checkout group validation + first 6 integration cases.
4. `e0806e4` — full plan merged into docs/plans/pricing-update.md.
5. `1599a9a` — ADR 043 + new rate card + `LENGTHS_ALLOWED_BY_GROUP` + rewritten pricing tests.
6. `77629dd` — migration 0113 enum, new household billing schemas, parent length-for-group superRefine.
7. `ddba04d` — parent + coach booking charge sites, reschedule pro-rate + parent length gate, no-show undo mirror, balance endpoint returns effective group.
8. `dcbace5` — coach billing endpoints (GET/PATCH/legacy-hours), migration 0114 CHECK relaxes, checkout 4-kid gate + top-up always-1 collapse.
9. `c87d34c` — plan doc progress log + backend close-out note.
10. `1f7d5ab` — Phase 8 integration tests + 15-min slot grid regression (13 new integration cases; `pricingAdr043.integration.test.ts`). 717/717 integration tests pass.
11. `bc4ff78` — align the Phase C "4-kid family can still buy 3-kid" test expectation to the new `four_kid_lessons_not_allowed` error code (Phase 3g gate runs before the generic group-mismatch check).

## UI status (not committed per Hector's instruction)

- Phase 4 — coach family detail (uncommitted, ready for review):
  - `BillingSettingsCard.tsx` with usual-group dropdown (Auto + 1/2/3/4), 4-kid toggle, 1-kid-rate toggle; Save calls `patchFamilyBillingAction`.
  - `LegacyHoursDialog.tsx` with hours (0.25 step), optional note, live preview "N hrs × $120 = $X"; submits via `addFamilyLegacyHoursAction`.
  - Coach family page fetches `fetchCoachFamilyBilling` and passes it into the content as `initialBilling`.
  - Three new server actions in `CoachFamilyDetailContent/actions.ts`: patch billing, add legacy hours, refresh billing.
- Phase 5 — parent balance + calendar chips (uncommitted):
  - Balance card hours line now reads "≈ N hours of {private|2-kid|3-kid|4-kid} lessons" off `balance.effectiveUsualGroupSize`.
  - New "See what this covers" expandable inside the balance card: group selector (1/2/3, +4 when flag on), three rows showing lesson counts at 60/45/30 for the chosen group. All three durations are shown as plain estimates for every group size; the parent-bookable length rule still governs what the calendar lets them book. Matches the approved mock at `docs/mocks/pricing/balance-card-see-what-this-covers.png` — no "Coach-booked only" tag.
  - Package tiles now lock to `effectiveUsualGroupSize` — no swimmer-count picker; each tile labels its group inline.
  - Buy-lessons swimmer pills shrink to the family's bookable range (1-kid only under always_charge_one_kid_rate; 1/2/3 by default; 1/2/3/4 when the four-kid flag is on). Summary line uses "N × D-minute {group-label} lesson(s)".
  - `CalendarConfigRow.tsx` accepts `allowedLengths` + `allowFourKidLessons`; disabled chips outside the set; `LengthForGroupHint` emits the per-group copy, including the 4-swimmer "Message Coach Jason to set one up." line.
  - `BookCalendarContent.tsx` derives `allowedLengths` from the current swimmer-count selection and forwards `allowFourKidLessons` from the server page.
  - Server booking page reads `allowFourKidLessons` from `/me/balance`.
- Phase 6 — FAQ + copy audit (uncommitted):
  - New FAQ row in `faqItems.tsx`: "Which lesson lengths work for which group sizes?" with the 1/2/3/4 table + the 4-swimmer "by arrangement. Message Coach Jason" copy.
  - Refund policy + email templates audited — no hardcoded user-facing prices to update; all new copy is em-dash-free.

Checks on the UI so far:
- `pnpm typecheck` clean.
- `pnpm lint` clean.
- `pnpm --filter web test -- --run`: 1917/1917 pass. Two existing BuyLessons tests updated for the new copy; one package test rewritten to assert the new group-lock behavior.
- `pnpm --filter web build` succeeds.

Still pending once Hector signs off on the UI:
- Commit the UI changes (Phase 4/5/6).
- Final `pnpm test:integration` across the full suite end-to-end.
- Phone + desktop click list (produced in the hand-off message).
