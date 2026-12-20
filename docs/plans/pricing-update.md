# Pricing update plan

Branch: `feature/pricing-update`. Approved by Hector 2026-12-19.

## Approved changes (Hector's final list)

1. Balance card "See what this covers": show 60, 45 and 30 min for every group size. Don't hide lengths parents can't book — they're estimates.
2. Labels say "private" for 1 and "2-kid", "3-kid", "4-kid" for 2/3/4. Not "sibling", not "semi-private".
3. When `always_charge_one_kid_rate` is on, the effective usual group is 1 everywhere it matters for money: package row shown, package checkout validation, hours line on the balance card. Test.
4. Default `usual_group_size` = active swimmers capped at 3, or at 4 only when `allow_four_kid_lessons` is on (unless the coach set `usual_group_size`). Test that a 4-swimmer family without the 4-kid OK can still buy the 3-kid package.
5. Parent reschedule: the length-for-group check only applies when the duration changes. A time-only move of an existing lesson that predates the new rules (e.g. a 2-kid 30 min) is allowed. Test.
6. No em dashes anywhere in new copy. Example replacement: "4 swimmers by arrangement. Ask your coach."
7. After each migration, check `pnpm db:generate` reports no drift. Timeout. No stdin.

Work-rule notes from Hector:
- Backend commits as we go.
- UI not committed until he reviews.
- If context gets heavy, update this file, commit backend, and tell him.
- At the end: run typecheck, lint, related tests, integration tests for booking and payments, web build. Then give him a phone + desktop click list.

## Baseline (snapshot before any changes)

- Price matrix lives in `packages/shared/src/lib/pricing.ts`. 1/2/3/4 swimmers × 30/45/60 min, 12 price cells. Package tiers `cannonball` (10h, 10% off) and `deep_end` (20h, 20% off).
- `households` table has only `id`, `name`, timestamps. **No pricing flags exist yet.** `apps/api/src/db/schema.ts:193-198`.
- Lesson label is "private" / "semi-private" / "N swimmers". `packages/shared/src/lib/lessonTypeLabel.ts`.
- Balance card hours line floors to 1-swimmer private hours only. `apps/web/src/content/AccountBalanceContent/AccountBalanceContent.tsx:199,219-226`.
- Package checkout (`apps/api/src/routes/payments.ts` + `services/stripe/checkout.ts`) accepts any `swimmerCount` from the body without checking against household config.
- Parent reschedule lives in `apps/api/src/routes/lessons.ts` around line 1799. Duration-change already reprices. No length-for-group check exists today.
- Last migration applied is `0111_fancy_mulholland_black.sql`.

## Phases

### A — DB + schema (backend, commit)
- Drizzle schema: add `usual_group_size` (int, nullable, CHECK 1..4), `always_charge_one_kid_rate` (boolean, default false), `allow_four_kid_lessons` (boolean, default false) to `households`.
- `pnpm db:generate` to produce a migration (no hand-writing).
- `pnpm db:generate` second run must report no drift.
- `pnpm db:migrate` locally, note that it ran.

### B — Shared helpers + tests
- Add `effectiveUsualGroupSize({ usualGroupSize, alwaysChargeOneKidRate, allowFourKidLessons }, activeSwimmerCount)`:
  - If `alwaysChargeOneKidRate` → 1.
  - Else if `usualGroupSize` is set → that value.
  - Else → `min(activeSwimmerCount, allowFourKidLessons ? 4 : 3)` clamped to ≥ 1.
- Update `lessonTypeLabel` to `private` / `2-kid` / `3-kid` / `4-kid`. Update all callers' snapshots/tests.
- Add a shared helper that returns, given a balance in cents, the floor-hours (half-hour step) for each of the 12 duration×group cells. Used by the balance card "See what this covers" grid.
- Unit tests for all three.

### C — Package checkout validation
- In `createCheckoutSession` + webhook re-check: for a package, require `body.swimmerCount === effectiveUsualGroupSize(household, activeSwimmerCount)`.
- Top-up stays unrestricted (parent can buy any single-lesson credit).
- Integration test: 4-swimmer family with `allow_four_kid_lessons = false` → default effective = 3 → `swimmerCount: 3` succeeds, `swimmerCount: 4` is rejected.
- Integration test: `always_charge_one_kid_rate = true` forces effective = 1 even for a 3-swimmer family.

### D — Parent reschedule
- Where reschedule enforces duration/group rules, only run the length-for-group check when `durationMinutes` changes; a time-only move keeps the lesson's existing duration/group.
- Integration test: pre-existing 2-kid 30 min lesson (grandfathered) can be time-moved by the parent even if new rules would reject that length for that group.

### E — Expose household flags via API
- `/me/balance` (or sibling `/me/household/pricing`) returns:
  - `usualGroupSize`
  - `alwaysChargeOneKidRate`
  - `allowFourKidLessons`
  - `effectiveUsualGroupSize` (computed server-side)
  - `activeSwimmerCount` (already available at the page layer)
- Shared Zod schema updated.

### F — Balance card grid (UI, no commit until review)
- Replace the single "≈ X hours of private lessons" line with a 4×3 grid (or 3×4, whichever fits phone): group sizes 1/2/3/4 × durations 60/45/30.
- Each cell shows an approximate count ("≈ 4 lessons", or "≈ 2.5 hours", pick one and be consistent).
- Honor `always_charge_one_kid_rate`: compute every cell at the 1-kid price.
- Labels on the group axis use "private"/"2-kid"/"3-kid"/"4-kid".
- Copy: no em dashes.

### G — Package card + buy-lessons labels (UI, no commit until review)
- Package cards' "Swimmers" pills → use the new labels.
- Buy-lessons section → same.
- `BuyLessonsSection` summary line ("6 × 60-minute lessons for 2 swimmers") → rework to use "2-kid lesson" phrasing without em dashes.

### H — Coach-facing settings for the new flags
- Coach can toggle `usual_group_size`, `always_charge_one_kid_rate`, `allow_four_kid_lessons` on a household.
- Backend route (parent-only on self? or coach-only? decide; expect coach-only per plan item 4's phrasing).
- UI on the family/household detail page.

### I — Final checks
- `pnpm typecheck`
- `pnpm lint`
- Related web + api unit tests
- `pnpm --filter api test:integration` (booking + payments)
- `pnpm --filter web build`
- Click list for Hector: phone + desktop.

## Progress log

- 2026-12-19: Plan written. Starting Phase A.
- 2026-12-19: Phase A landed (commit d1df222). Migration 0112 adds the three columns, applied locally, no drift.
- 2026-12-19: Phase B landed (commit 0fda227). Shared helpers + 2-kid labels. Shared suite 368/368.
- 2026-12-19: Phase C: backend validation + integration tests green (6 new cases, 704/704 integration tests pass). Ready to commit.
- 2026-12-19: Phase D blocked on a question — what exactly is the "length-for-group" rule? See "Open questions" below.

## Open questions

- **D1: What is the length-for-group rule?** The plan says the check applies on parent reschedules "when the duration changes" and that a legacy 2-kid 30 min can still be time-moved. That implies some duration × group combos are not valid under the new rules. The rule itself isn't spelled out — options I can think of:
  - (a) 30 min only for 1 kid; 2-kid+ requires 45 or 60; 4-kid requires 60.
  - (b) Rule keyed off household flags somehow.
  - (c) Coach-set minimum duration per group size.
  Pausing Phase D until the user confirms the table.
