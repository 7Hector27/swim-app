# 039 — Multi-set time standards, meets reshape, and DQ flag

**Date:** 2026-12-18
**Status:** Accepted. Section 6 is replaced by [ADR 049](049-times-and-cuts-tabs.md): cut times are now read-only.
**Related:** `docs/plans/time-standards.md`, `docs/mocks/time-standards/`

## Context

The app shipped with a single `motivational_standards` table modelled on USA Swimming's B/BB/A/AA/AAA/AAAA tiers for one age-group list, keyed by `(standard_name text, age_group text)` with 6-value CHECK constraints. Jason also coaches swimmers through the Irvine Swim League, which publishes a different cut format (single "qualified" threshold per event / age group, with its own age brackets). SCS 8&U and SCS championship cuts are on the roadmap behind ISL. The single-table shape cannot express any of them without hard-coded migrations each season.

The meet shape had three other issues blocking the standards surface:

- `meets.meet_date` was a single column, so a multi-day meet had no way to say "Dec 6 to 7" and the standards-age math had no anchor.
- Every meet implicitly used USA Swimming cuts for chip rendering. ISL meets need their own set.
- `meet_swims.time_hundredths` was `NOT NULL` and there was no way to record a disqualification, so coaches had to leave the swim out entirely, which also dropped the entry from the meet's "swims" list.

Hy-Tek-style results-file import was in the original plan as Phase 7. It stays on the roadmap but is not shipped on this branch — we need a real results file in hand to design the parser against, not a sample from the web.

## Decision

### 1. Multi-set standards model

Replace `motivational_standards` with five tables:

| Table | Purpose |
|---|---|
| `standard_sets` | One row per published cut set (`usa-swimming`, `isl-...`, future `scs-8u`, `scs-championship`). Carries `key`, `name`, `kind in ('levels', 'qualifying')`, `valid_from date`, `valid_to date`. |
| `standard_set_levels` | Levels within a set. For USA Swimming: B/BB/A/AA/AAA/AAAA with `display_order` 1..6 (slow → fast). For a qualifying set: a single level like `ISL Champs` or `Qualified`. |
| `standard_set_age_groups` | Age brackets within a set, each with `min_age`/`max_age` (null = unbounded on that side) and a human `label`. Per-set, because every publisher draws boundaries differently. |
| `standard_cuts` | One cut time for `(set, level, age_group, event, course, sex)`. Unique on that tuple. Replaces `motivational_standards`. |
| `standard_cuts_audit` | One row per edit on a `standard_cuts` row. `previous_cut_hundredths`, `new_cut_hundredths`, `changed_by`, `reason`. |

Lookup logic:
- A `levels` set returns "highest level reached + next cut + gap". Ordering comes from `display_order`, not from any hard-coded tier name.
- A `qualifying` set returns "qualified y/n + gap to the single cut".
- A set's validity window is on the SET, not on each cut row. Lookup for a swim on date `D` picks the `standard_sets` row whose `[valid_from, valid_to]` contains `D`. Mid-period amendments are modelled as overlapping `standard_sets` rows; unique constraint on `(key, valid_from)` lets the newer row win. A set whose `valid_to` passes without a replacement is "expired" and the UI surfaces that.

All cut-matching logic lives in `packages/shared/src/lib/cuts.ts` as pure functions (`ageOnDate`, `ageGroupForSwimmer`, `cutsForLevelsSet`, `cutsForQualifyingSet`, `focusEventsForSwimmer`, `agingUpSoon`). The functions take a caller-provided `CutLookup` pre-indexed by `(ageGroupId, eventDistance, eventStroke, course, sex, levelId)`. No DB access in the shared package.

**Rejected alternative:** keep `motivational_standards` and fork a `isl_standards` table (and another for SCS). Each new set would be a code change rather than a data change. The multi-set model lets ISL land as a data-only migration (`0105_seed_isl_qualifying_standard_set.sql`) and SCS as two more.

**Rejected alternative:** a global `MotivationalAgeGroupSchema` Zod enum covering every known bracket. Three sets with different bucket cutoffs made the enum the wrong shape; FKs into a per-set age-group table are the right shape. The legacy `AgeGroupSchema` / `ageToGroup()` stay untouched for the ISL / club leaderboards and the golf-score trends, which use their own 6-value bracket enum.

### 2. Meets: start / end dates and standard set

- Rename `meet_date` → `start_date`.
- Add `end_date date NOT NULL` with `CHECK (end_date >= start_date)`.
- Add `standard_set_id uuid NOT NULL` with FK to `standard_sets.id`. The new-meet form defaults to the USA Swimming set whose validity window contains the meet's start date. Switching the set on an existing meet re-renders the chips on results / entry screens without touching any `standard_cuts` rows or PBs.
- The meet-day age for standards is the swimmer's age on **`start_date`**, not any mid-meet date. Documented in the shared `ageOnDate` helper.
- The PATCH validator for `swumOn` requires `swumOn BETWEEN start_date AND end_date`.

### 3. `meet_entries` (new table)

Who is swimming at a meet. Powers the "X of Y entered" count on the results page and the swimmer order on the enter-times screen. Optional per meet: an empty entries list for a meet means "every active swimmer is potentially entered". Columns: `(meet_id, swimmer_id, created_by, created_at, updated_at)` with unique `(meet_id, swimmer_id)`.

### 4. DQ flag + nullable time

- Add `meet_swims.is_dq boolean NOT NULL DEFAULT false`.
- Relax `time_hundredths` to nullable.
- Add `CHECK (is_dq OR time_hundredths IS NOT NULL)` so a time is still required for every non-DQ swim.
- Every PB and standards-matching query filters `is_dq = false` (and `time_hundredths IS NOT NULL` on routes where the schema can express that).
- ADR 022 / 032's locked-identity trigger does not cover `is_dq` or `time_hundredths`, so these columns update through normal routes without the merge-bypass setting.
- UI render rule: `is_dq && time == null` → "DQ"; `is_dq && time != null` (coach entered a time first, then tapped DQ) → "DQ · 34.12".

### 5. `standard_cuts_audit.changed_by ON DELETE SET NULL`

The audit FK references `profiles.id` with `ON DELETE SET NULL` (migration 0107). Coach account deletion is not supported today (ADR 034 is parent-only), but when it is built, the audit rows must not be the thing that blocks the delete. Historical edits survive with `changed_by = NULL` and render with the existing "Unknown coach" fallback; the audit exists for its before/after values, which are what admin history needs. `ON DELETE CASCADE` was rejected because deleting a coach would then delete every standards edit they ever made.

### 6. `/coach/standards` admin surface

Coach-only grid at `/coach/standards`:
- Set picker, course / age-group / sex filters, one row per event, one column per level.
- Tap a cut to edit with the shared `TimeInput` plus an optional free-text reason.
- **Order invariant.** For `levels` sets, cuts must stay strictly faster from slowest level to fastest within the same slice (set, age group, event, course, sex). The server rejects edits that would break the invariant.
- **Transactional check.** Both the PATCH and the reset handlers lock the full slice with `SELECT ... FOR UPDATE on standard_cuts` inside the transaction before the order check. Two concurrent edits to adjacent levels serialize: the second transaction waits for the first to commit, re-reads the updated slice, and then either passes or rejects. Without the lock, two individually-valid writes could land values that together violate the invariant (regression test: `serializes concurrent edits to adjacent levels in the same slice`).
- **Audit.** Every write (edit, reset) writes a `standard_cuts_audit` row in the same `db.transaction()` as the `standardCuts` UPDATE (CLAUDE.md audit-log rule). Resets record `"reset_to_original"` as the reason.
- **Marker.** The UI shows a small marker on a cell only when the current value differs from the stashed original. After a reset the marker disappears; the audit history is still reachable through a "View history" link in the edit modal.

### 7. Phase 7 deferred

Hy-Tek `.cl2` / `.hy3` results import is out of scope for this branch. Jason will drop a real results file from a scored meet first; we'll design the parser against that file, not against a sample from the web. Phase 7 ships separately.

### 8. Where the user reaches Standards

Standards is a once-a-season page, not a daily destination. It is in the mobile More sheet (below Meets). It is **not** on the desktop top-bar. Desktop users reach it through an "Edit time standards ›" link on the Times & cuts board. Direct URL (`/coach/standards`) always works.

## Consequences

- Schema delta:
  - `standard_sets`, `standard_set_levels`, `standard_set_age_groups`, `standard_cuts`, `standard_cuts_audit`, `meet_entries` created.
  - `motivational_standards` dropped (was empty).
  - `meets.meet_date` → `start_date`, `end_date` added.
  - `meets.standard_set_id` NOT NULL added.
  - `meet_swims.is_dq` added; `meet_swims.time_hundredths` relaxed to nullable with CHECK.
  - `standard_cuts_audit.changed_by` ON DELETE SET NULL.
  - Migrations 0101..0107.
- `packages/shared`:
  - `MotivationalAgeGroupSchema` not created; the earlier plan's fork is replaced by per-set DB rows.
  - Legacy `AgeGroupSchema` / `ageToGroup()` untouched (still used by the ISL / club leaderboards and golf-score trends).
  - New schemas under `schemas/standards.ts` for sets, levels, age groups, cuts, audit entries, and admin grid responses.
  - New shared library `lib/cuts.ts` with the seven pure functions above, each unit-tested.
- Master board (`apps/api/src/lib/leaderboard.ts`): rewritten to read from `standard_cuts` via the `usa-swimming` set, ordering levels by `display_order` instead of hard-coding tier names. Public behaviour unchanged.
- Every PB / cut query filters `is_dq = false` (safety net that also catches historical practice rows per ADR 0045).
- The audit log for standards grows without bound. Not a problem at Jason's scale; add a retention policy later if we grow.
- Set expiration is silent today. A daily cron that emails on `valid_to - today <= 14 days` is on the roadmap; captured as "Later" in the plan.
- Coach account deletion is not blocked by standards audit rows (point 5 above). Unlinked swimmers still block it (ADR 038). The two rules combine, not conflict.
- The shared `TimesViewResponse` carries a swimmer's full `lastName` on both the coach and the parent mirror routes. The parent route is household-gated by `requireHouseholdMember` + `requireHouseholdSwimmer`, so the only name a parent ever sees is their own swimmer's. Documented in `docs/accounts.md`. The `MeetResultSwimmerCard.lastName` and `MeetResultStillToEnter.lastName` fields remain coach-only because those shapes enumerate other families' swimmers.

## Later (not building now)

- **Phase 7 Hy-Tek import.** Deferred until a real results file is in hand.
- **Set-expiration cron.** Daily job that emails Hector when any `standard_sets.valid_to - today <= 14 days`.
- **Standards retention policy.** `standard_cuts_audit` never shrinks today; revisit if the table outgrows its usefulness.
