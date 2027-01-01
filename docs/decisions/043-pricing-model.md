# 043 — Pricing model: new rate card, per-family billing, re-price safety

**Date:** 2026-12-19
**Status:** Accepted
**Related:** ADR 029 (coach booking), ADR 030 (parent batch booking), ADR 036 (payments, Stripe, balance ledger), ADR 038 (coach-created swimmers), ADR 041 (coach batch booking), `docs/plans/pricing-update.md`, `packages/shared/src/lib/pricing.ts`, `apps/api/src/db/migrations/0112_common_piledriver.sql`.

## Context

Jason reset the rate card. The old ladder was `1=$120, 2=$180, 3=$198, 4=$216` per hour, which produced one awkward half-dollar cell (3 kids × 45 min = $148.50) and a 3-kid price that read "sibling discount got weird at three". The new ladder is `1=$120, 2=$160, 3=$216, 4=$288` per hour — every quarter-hour lands on a whole dollar and the per-swimmer rate reads as a cleaner family-size multiplier.

Three billing behaviors also come in with the new card:

- A "usual group size" for each family that drives the package card parents see and the coverage line on the balance card. For most families this is the active-swimmer count; the coach can override.
- A toggle that forces the 1-kid rate for families like the Wans — the family runs as a group, but the parent is billed as if each kid were private.
- A toggle that gates 4-kid lessons behind an explicit coach OK. Not every family can book 4-kid without talking to Jason first.

Parent booking also gets length-for-group constraints — a 30-minute 3-kid lesson isn't a product Jason wants parents to self-book — while coach booking stays unconstrained (Jason can book anything).

The real risk around the rate-card change is *old lessons*. Cancels, no-show undos, and duration-change reschedules must not silently re-price a lesson that was booked at the old card. The ledger is already the price-of-record; the fix is to stop recomputing from the current card.

Jason also needs a way to credit legacy out-of-band package purchases to a family's balance without pretending they were bought through Stripe.

## Decision

### 1. New rate card

`packages/shared/src/lib/pricing.ts` is the single source of truth. The hourly rate map becomes:

```
HOURLY_RATE_CENTS = { 1: 12_000, 2: 16_000, 3: 21_600, 4: 28_800 }
```

`priceForLesson(duration, swimmerCount) = (hourlyRate × duration) / 60` already matches Jason's "billed by the minute" wording. The full 12-cell matrix lands on integer cents with no half-dollar case; package discounts (10% Cannonball, 20% Deep End) stay as-is and derive their dollar amounts from the hourly map, so updating the map is the only numeric change.

| kids | 30 min | 45 min | 60 min | 10-hr credit / price | 20-hr credit / price |
|------|--------|--------|--------|----------------------|----------------------|
| 1    | $60    | $90    | $120   | $1,200 / $1,080      | $2,400 / $1,920      |
| 2    | $80    | $120   | $160   | $1,600 / $1,440      | $3,200 / $2,560      |
| 3    | $108   | $162   | $216   | $2,160 / $1,944      | $4,320 / $3,456      |
| 4    | $144   | $216   | $288   | $2,880 / $2,592      | $5,760 / $4,608      |

### 2. Length-for-group rule — parent only

The shared module exports `LENGTHS_ALLOWED_BY_GROUP` and the predicate `isParentBookableLength(duration, swimmerCount)`:

```
1 kid  → 30, 45, 60
2 kids → 45, 60
3 kids → 60
4 kids → 60   (also gated on allow_four_kid_lessons at the family level)
```

Parent paths enforce this at three layers so the error surface is consistent:

1. `CreateLessonBodySchema` and `BatchPickSchema` superRefine → 422 `invalid_length_for_group_size`.
2. The parent route handler re-checks before pricing (defense in depth).
3. The parent-side duration pickers render only the allowed chips for the current swimmer count.

Coach paths skip this check. Jason can book any combination; parents cannot self-book shapes Jason doesn't sell to the public.

### 3. Three per-family billing toggles

Migration `0112_common_piledriver.sql` adds three columns to `households`:

- `usual_group_size smallint NULL CHECK (usual_group_size BETWEEN 1 AND 4)` — coach override. `NULL` means "derive at read time from active-swimmer count, capped at 3, or 4 when `allow_four_kid_lessons` is on".
- `allow_four_kid_lessons boolean NOT NULL DEFAULT false` — the 4-kid gate for parent booking + 4-kid packages.
- `always_charge_one_kid_rate boolean NOT NULL DEFAULT false` — collapses `effectiveCount` to 1 everywhere money is computed.

The derived `effectiveUsualGroupSize(household, activeSwimmerCount)` is the lens every surface uses. It lives in shared pricing so coach + parent code paths share the derivation:

```
effectiveUsualGroupSize = alwaysChargeOneKidRate
  ? 1
  : (usualGroupSize ?? min(max(1, activeSwimmerCount), allowFourKidLessons ? 4 : 3))
```

And the per-charge pricing group is:

```
effectiveCount = alwaysChargeOneKidRate ? 1 : rawCount   // where rawCount is lesson_swimmers.length
```

### 4. Re-pricing rules

The ledger (`household_balance_ledger.amount_cents`) is the price-of-record. We stop recomputing from the current rate card at every re-price site:

| Flow | New rule |
|------|----------|
| Cancel refund | Reads stored `lesson_charge.amount_cents`, flips sign. Unchanged. |
| No-show undo recharge | Reads the magnitude of the matching `refund_to_balance` row and recharges that exact amount. Falls back to `priceForLesson(dur, swimmerCount)` only when no refund row exists (defense, shouldn't happen in production). |
| Reschedule — time/location only | No ledger touch. Unchanged. |
| Reschedule — duration change | `newPriceCents = round(|outstanding.amountCents| × newDur / oldDur)`. Refunds the old charge, writes the new charge, both in the same tx. The `round` is a safety net; every current-card combo is exact. |
| New bookings (parent and coach) | `priceForLesson(duration, effectiveCount)`. Always at the then-current rate card. |

The arithmetic on reschedule pro-ration is exact for every new-card combo. It's also exact for every old-card combo except the one $148.50 lesson (3-kid × 45), which pro-rates cleanly to $99 (× 2/3) or $198 (× 4/3) — both whole cents. The `Math.round` is a defensive guard against future card changes, not a correctness requirement.

### 5. Packages and top-ups

Packages are parented to the household's effective group size. The parent balance page shows exactly one package tile per tier (Cannonball, Deep End), priced at the effective group rate. The checkout service rejects a mismatched `body.swimmerCount` with 422 `invalid_package_group` — this is a backstop; the UI is also gated.

4-kid packages are additionally gated on `allow_four_kid_lessons`. Checkout returns 422 `four_kid_lessons_not_allowed` when the request is a 4-kid purchase for a family without the flag.

Top-ups apply the same `effectiveCount` rule for pricing. A family with `always_charge_one_kid_rate` can only top up at the 1-kid rate; 4-kid top-ups are gated identically to 4-kid packages.

Webhook re-validation stays amount-based: it recomputes `packagePrice(tier, swimmerCount)` or `priceForLesson(dur, swimmerCount) × quantity` from the Stripe metadata the session was created with, so a tampered swimmerCount in flight trips amount-mismatch and never credits the ledger.

### 6. Legacy-hours import

A new ledger entry type `legacy_hours_import` lets Jason credit out-of-band package purchases. A custom migration (0113) adds the enum value; the follow-up migration (0114) uses it in CHECK constraints. Postgres allows `ALTER TYPE … ADD VALUE` inside a transaction block on PG 12+, but forbids using the new value in the same transaction unless the type was created in that transaction. Drizzle's runtime migrator wraps all pending migrations in a single transaction, so 0114 references `legacy_hours_import` via `entry_type::text` to avoid materializing the uncommitted enum label — see ADR 045.

`POST /coach/households/:id/balance/legacy-hours` accepts `hours` (positive, ≤ 200) and an optional `note` (≤ 500 chars). In a single transaction:

1. Compute `amountCents = round(hours × 12_000)` — Jason's directive: all legacy hours credit at the 1-kid rate, regardless of the family's flags.
2. Insert the `legacy_hours_import` ledger row (positive amount, actor = coach, reason = note).
3. Insert the `householdAuditLog` row.

The balance-history surface renders it as `"Old-package hours · N hrs"` where N is `amount_cents / 12000` at half-hour precision.

The append-only trigger on `household_balance_ledger` is indifferent to the new value — it blocks `UPDATE`/`DELETE`, not specific entry types.

### 7. Slot grid

The slot generator in `apps/api/src/lib/slots.ts` already steps the 15-minute cadence (`FIFTEEN_MS` at line 57; loop at line 297 steps by it). 45-minute lessons already start at :00, :15, :30, :45. The pricing update doesn't change the engine; it adds an assertion in the slot tests so future refactors don't regress the cadence.

### 8. Coach-facing billing settings

`PATCH /coach/households/:id/billing` writes one `householdAuditLog` row per changed field so the history reads as a diff. Returns the `HouseholdBillingSummary` the family-detail page needs.

## Non-goals

- Rolling the old rate-card charges forward. The ledger holds what the family paid; cancel + no-show undo already respect the stored price.
- Multi-currency. USD only, integer cents, same as ADR 036.
- Per-swimmer pricing. The toggle surface is per-family; a mixed-rate household is out of scope.

## Amendments

- **2026-12-31: swimmers 3 and under take 30-minute lessons (parent booking only).** The site has always said so, but nothing checked it. `packages/shared/src/lib/lessonRules.ts` holds the rule and `apps/api/src/lib/parentLessonRules.ts` applies it to single, multiple and recurring bookings, previews, and length changes on a reschedule. The API answers 422 `swimmer_needs_short_lesson`.
  - Age is counted on the lesson's date in Los Angeles, so a swimmer who turns 4 before the lesson can book any length for it.
  - Two or more swimmers can't book 30 minutes (section 2), so a swimmer this young can't be in a shared lesson a parent books. The page tells the parent to book separately or contact Coach Jason.
  - Coach can book any length. Moving an existing longer lesson to a new time still works.
- **2026-12-31: `always_charge_one_kid_rate` and the 4-kid gate now apply to Multiple and Recurring.** Section 3 already said so, but only single lessons followed it. Batches booked before this charged the group price. `scripts/check-one-kid-overcharges.sql` (read only) lists any charges that still stand.
- **2026-12-31: adding credit for several lessons adds exactly what is missing.** Checkout takes a new `shortfall` kind that lists the lessons. The server prices them and subtracts the live balance. A single lesson still adds one full lesson.
- **2026-12-31: the balance hours line is based on one swimmer.** `approximatePrivateHours` now always uses the 1-swimmer rate, and the line reads "About N hours of one-on-one lessons" on every parent and coach surface. The group-rate figure read as if it were private hours, so a 3-swimmer family with $684 saw "3 hours of private lessons" instead of 5.5. Packages, top-ups and the "What this covers" grid still use the effective group size.

- **ADR 036 (payments).** Adds a new ledger entry type `legacy_hours_import`. Adds `effectiveCount` and 4-kid gating at every charge site (parent booking, coach booking, package checkout, lesson topup). The webhook re-validation surface is unchanged.
- **ADR 029 (coach booking).** Coach-booked lessons honor `always_charge_one_kid_rate` for pricing. The 4-kid gate does not apply to coach paths.
- **ADR 030 (parent batch booking).** Each `BatchPick` is refined by `isParentBookableLength`. Batch 4-kid picks are rejected when `allow_four_kid_lessons` is off.
- **ADR 041 (coach batch booking).** No change — the coach is unconstrained on length-per-group.
