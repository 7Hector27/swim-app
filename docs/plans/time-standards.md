# Time standards and cuts

Status: draft.
Owner: Hector.
Related: `docs/mocks/time-standards/README.md` (overrides this plan where they disagree).

## Why

Jason wants to see, for every swimmer, their current USA Swimming motivational level per event, their next cut, and how far off they are. The infrastructure for matching a PB against a cut already exists (ADR 023, `motivational_standards` table, `highestStandard()` library, Master board). What's missing is the data, the meet-day age model, the UI surfaces outside the Master board, and the operational screens for coaches to actually run a meet.

We're also fixing two shaped-wrong parts of the data model in the same change: single-day meets and a DQ flag that doesn't exist. Both block the standards logic from being correct.

## Scope (from mocks/README)

Replace `motivational_standards` with a multi-set model (`standard_sets` + per-set `standard_set_levels` + per-set `standard_set_age_groups` + renamed `standard_cuts`) that supports USA Swimming motivational (levels), SCS 8&U + SCS championship cuts (qualifying), Irvine Swim League (format TBD), and future sets from day one. Phase 1 only imports USA Swimming; SCS and ISL come in later phases once we have their sheets. Rename `meets.meet_date` → `start_date` and add `end_date`. Add `meets.standard_set_id` (picked per-meet). Add a "who's swimming" entries table. Add a DQ flag on `meet_swims` that excludes those swims from PBs and cuts. Build a `/coach/times` board, a swimmer Times tab + progress section, a `/coach/standards` admin screen, and a Hy-Tek results import with preview.

**Set kinds:**
- `levels` — N ordered levels per age-group / event / course / sex (USA Swimming: B, BB, A, AA, AAA, AAAA). Cut logic returns the highest level reached + next cut + gap.
- `qualifying` — one level per age-group / event / course / sex (SCS JAG/WAG/SumAG, SCS 8&U). Cut logic returns a boolean "qualified" + gap-to-qualify.

Out of scope (even though some appear in mocks): practice goals, skill-change markers on the chart, "Copy last season" and "Import CSV" buttons on the standards page (standards come from the publisher's source files), relays.

## PBs today — practice swims

PBs are already computed as `MIN(time_hundredths) WHERE swim_type = 'meet'` in all three code paths that compute them (`parentProgress.ts:281-290`, `coachSwimmers.ts:1116-1128,1727-1737`). ADR 0045 dropped the practice-swim concept — new swims are always `meet`. So the mock's rule "only meet swims count" is already enforced for PBs; the filter stays as a safety net for pre-ADR-0045 rows.

**Recommendation:** keep the `swim_type = 'meet'` filter on every PB and cut query. It's a one-line safety net and makes the intent explicit at every call site. Don't try to drop the `swim_type` column — ADR 0045 kept it on purpose.

## Schema changes

Each migration is generated with `pnpm db:generate`. Custom SQL (CHECK rename, backfill) uses `--custom`.

### 1. Multi-set standards: `standard_sets`, `standard_set_levels`, `standard_set_age_groups`, `standard_cuts`

Current state: `motivational_standards` table exists, is empty, has a 6-value CHECK constraint on `age_group` (migration 0027), no season column, hard-codes B..AAAA via `motivationalStandardNameEnum`.

**The plan replaces the single table with four tables.** `motivational_standards` is dropped (empty, safe) and recreated as `standard_cuts` with FKs into the new catalog tables. This avoids a brittle `(standard_name text, age_group text)` pair constrained by hard-coded CHECKs that can't express SCS or ISL.

**New schema:**

```
standard_sets
  id uuid pk
  key text unique not null           -- 'usa-swimming', 'scs-8u', 'scs-championship', 'isl'
  name text not null                 -- human label for /coach/standards and meet dropdowns
  kind text not null check (kind in ('levels','qualifying'))
  valid_from date not null           -- dates, not years: SCS sets run Sep to Aug
  valid_to date not null
  created_by uuid fk → profiles.id
  created_at, updated_at timestamptz
  check (valid_to >= valid_from)

standard_set_levels
  id uuid pk
  standard_set_id uuid fk → standard_sets.id on delete cascade
  name text not null                 -- 'B','BB','A','AA','AAA','AAAA' | 'JAG','WAG','SumAG' | 'Qualified'
  display_order int not null         -- 1..N; faster level = higher number
  unique (standard_set_id, name)
  unique (standard_set_id, display_order)

standard_set_age_groups
  id uuid pk
  standard_set_id uuid fk → standard_sets.id on delete cascade
  key text not null                  -- '10-under', '8-under', '11-12', etc.
  label text not null                -- '10 & under', '8 & under', '11-12'
  min_age int                        -- null = no lower bound
  max_age int                        -- null = no upper bound
  display_order int not null
  unique (standard_set_id, key)

standard_cuts  -- replaces motivational_standards
  id uuid pk
  standard_set_id uuid fk → standard_sets.id on delete cascade
  standard_level_id uuid fk → standard_set_levels.id on delete restrict
  age_group_id uuid fk → standard_set_age_groups.id on delete restrict
  event_distance int not null
  event_stroke stroke_enum not null  -- reuses existing enum
  course course_enum not null        -- reuses existing enum
  sex sex_enum not null              -- reuses existing enum
  cut_time_hundredths int not null
  created_by uuid fk → profiles.id
  created_at, updated_at timestamptz
  unique (standard_set_id, standard_level_id, age_group_id, event_distance, event_stroke, course, sex)

standard_cuts_audit  -- edit history
  id uuid pk
  standard_cut_id uuid fk → standard_cuts.id on delete cascade
  previous_cut_hundredths int not null
  new_cut_hundredths int not null
  changed_by uuid fk → profiles.id
  changed_at timestamptz
  reason text
```

**Validity semantics.** `valid_from` / `valid_to` live on the SET, not on every cut row. The lookup for a swim on date `D` picks the set rows where `valid_from <= D <= valid_to`. If a set's `valid_to` passes without a replacement, the UI treats it as "expired" (see "Later" section for the cron warning). If USA Swimming amends mid-quad, insert a second `standard_sets` row (same `key` + different `valid_from`) and the lookup picks the row with the largest `valid_from <= D` that still contains `D`. The unique constraint on `standard_sets.key` therefore must be **(key, valid_from)** rather than key alone — correction baked into the migration.

**Age groups per set, not global.** The old `MotivationalAgeGroupSchema` Zod enum is **not created** (reversing the previous plan). Age-group values are per-set DB rows, validated by FK, labelled by `label`. The shared cut-logic takes an `age_group_key: string` and trusts the caller. Matching: compute swimmer age on meet start date → compare against `(min_age, max_age)` per set → pick the matching `standard_set_age_groups` row.

**Levels per set, not global.** No `motivationalStandardNameEnum`. Levels are per-set DB rows. `display_order` defines "faster" so cut logic can sort without hard-coding `B < BB < A < ...`.

**Default seeding** (migration data, one commit per set as sheets land):
- Phase 1: insert `usa-swimming` set (kind=levels, valid 2024-09-01 to 2028-08-31) + its 6 levels + 5 age groups.
- Later (user-driven, out of this plan's scope until sheets arrive): `scs-8u`, `scs-championship`, `isl`.

Blast radius:

| Consumer | File | Change |
|---|---|---|
| New Drizzle tables | `apps/api/src/db/schema.ts` | Add four tables; drop `motivational_standards` + `motivationalStandardNameEnum` |
| Barrel exports | `packages/shared/src/index.ts` | Export `StandardSetSchema`, `StandardSetLevelSchema`, `StandardSetAgeGroupSchema`, `StandardCutSchema` |
| Drop stale zod | `packages/shared/src/schemas/leaderboard.ts` | Remove any `motivationalStandardName` type; the Master board now reads levels from `standard_set_levels` dynamically |
| Master-board standards match | `apps/api/src/lib/leaderboard.ts:181-203` (`highestStandard`), `apps/api/src/routes/leaderboard.ts:134-144`, `apps/api/src/routes/coachLeaderboard.ts:209-219,249` | Rewrite: load the `usa-swimming` set's levels and age groups, compute swimmer age-group from the set's `min_age`/`max_age`, query `standard_cuts`. Public behavior unchanged. |
| Master-board tests | `apps/api/src/__tests__/leaderboard.lib.test.ts:32,52`, `.../leaderboard.integration.test.ts` | Update fixtures to insert a `standard_sets` row + levels + age groups + cuts, not raw `motivational_standards` rows |
| Docs | `docs/data-model.md:1172` | Replace the motivational section with the multi-set section |
| UI copy | `BoardTable.tsx:32-40` renders tier name as a string — no behavioral change, but lose the hard-coded `AAAA`/`AAA` styling switch and drive from `display_order` instead | Minor |

Explicitly **unchanged**: `packages/shared/src/lib/ageGroup.ts`, ISL/club leaderboard rendering (they use the legacy `AgeGroupSchema` and `ageToGroup` for their own age buckets), `apps/api/src/lib/golfScoreTrends.ts`, `apps/api/src/__tests__/leaderboard.test.ts:155-171` `ageToGroup` tests.

**Why drop the previously-planned `MotivationalAgeGroupSchema` fork?** The fork fixed the age-group values for a single set. With three sets each defining their own age brackets, the enum becomes the wrong shape; FKs to a per-set age-group table are the right shape. No Zod enum for age groups at all — the string comes out of the DB, labelled by the set.

### 1a. `meets.standard_set_id`

- Add `standard_set_id uuid fk → standard_sets.id` on `meets`. Nullable **during** the migration (backfill), NOT NULL after — backfill sets every existing meet to the `usa-swimming` set.
- The new-meet form (Phase 3) adds a "Standard set" dropdown; USA Swimming is the default selection. Switching it on an existing meet re-renders the chips on the results / entry screens but does not touch any `standard_cuts` rows or PBs.
- The entry and results screens read the meet's set for the level/PB/gap chips. The swimmer Times tab (Phase 4) ignores the meet's set and shows every set the swimmer matches, side by side.

### 2. `meets`: start/end dates

- Rename `meet_date` → `start_date` (custom SQL). Add `end_date date NOT NULL` with backfill `UPDATE meets SET end_date = start_date` in the same migration. Add CHECK `end_date >= start_date`.
- Drop the existing PATCH validator rule `swumOn >= meet.meetDate` (`meets.ts:196-208`) and replace with `swum_on BETWEEN start_date AND end_date`. Apply the same check to `CreateMeetSwimBodySchema` and the batch insert path.
- Meet-day age for standards = age on `start_date`. Document this constant in the age helper.

Blast radius of the rename (every line that reads `meet_date` or `meetDate`):

| Consumer | File | Change |
|---|---|---|
| Drizzle schema | `apps/api/src/db/schema.ts:989-997` | Rename column + add end_date |
| Zod schemas | `packages/shared/src/schemas/meets.ts:21-37,45-55,118-158` | Rename field in `MeetResponseSchema`, `CreateMeetBodySchema`, `MeetSwimResponseSchema`, `MeetDetailSwimResponseSchema`, `MeetWithSwimsResponseSchema`, `PatchMeetBodySchema`; add `endDate` everywhere |
| API routes | `apps/api/src/routes/meets.ts`, `apps/api/src/routes/coachSwimmers.ts` (list, detail, batch) | Return start/end; validate `swumOn` range |
| Score history | `apps/api/src/lib/scoreHistory.ts` (if it reads `meetDate` — spot-check during phase 1) | Rename reference |
| Parent progress | `apps/api/src/routes/parentProgress.ts:301,323` | Rename in PB response |
| Web content | `CoachMeetsContent.tsx`, `CoachMeetDetailContent.tsx`, `AddSwimForm.tsx`, actions | Field rename + render range ("Dec 6 to 7") |
| Tests | `meetsUI.test.tsx`, `meetDetailPending.test.tsx`, `meetDetailEntry.test.tsx`, `addSwimForm.test.tsx` | Fixture rename |

Date range render helper: a pure function in `packages/shared/src/lib/formatDateRange.ts` — same day → "Dec 6"; cross-month → "Nov 30 to Dec 1"; same month → "Dec 6 to 7". Never ISO on-screen (mock rule).

### 3. `meet_entries` (new table)

Who's swimming in a meet. Powers "X of Y entered" and the swimmer order on the entry screen.

- Columns: `id` uuid pk · `meet_id` uuid → meets(id) on delete cascade · `swimmer_id` uuid → swimmers(id) on delete restrict · `created_by` uuid → profiles(id) · `created_at` · `updated_at`.
- Unique on `(meet_id, swimmer_id)`.
- Index on `(meet_id)`.
- Optional per README; if the list is empty for a meet, the UI treats every active swimmer as potentially entered.

### 4. `meet_swims.is_dq` (new column) + nullable time on DQ

- `is_dq` boolean, not null, default false.
- Relax `time_hundredths` to nullable. Add CHECK `is_dq OR time_hundredths IS NOT NULL` so a time is still required for every non-DQ swim.
- Every PB query and standards-matching query gets `AND is_dq = false` added. ADR 038's locked-identity trigger does not touch `is_dq` or `time_hundredths`, so UPDATE is allowed through normal routes.
- `CreateMeetSwimBodySchema`, `CreateMeetSwimsBatchRowSchema`, `PatchMeetSwimBodySchema` all gain `isDq?: boolean`. `timeString` becomes required unless `isDq === true`.
- Response schemas (`MeetSwimResponseSchema`, `MeetDetailSwimResponseSchema`) gain `isDq: boolean` and `timeHundredths` becomes nullable. `PersonalBestSchema` stays non-nullable (DQs can't be a PB by construction).
- UI render rule: when `isDq && timeHundredths == null`, render "DQ" in place of the time. When `isDq && timeHundredths != null` (coach typed a time first, then tapped DQ), render "DQ · 34.12" so the raw time is still visible but the chip explains it's disqualified.

## Cut logic (pure functions in `packages/shared`)

All logic lives in `packages/shared/src/lib/cuts.ts` so coach server, API, and client agree. No DB in these files; they take plain inputs and return plain outputs. Everything is unit-tested with Vitest.

The functions branch on **set kind**. A `levels` set has multiple ordered levels per event; a `qualifying` set has exactly one level. The shapes diverge, so the public API returns a discriminated union.

Shared types (from the DB, caller-shaped):

```ts
type SetKind = "levels" | "qualifying"

interface Level { id: string; name: string; displayOrder: number }
interface AgeGroup { id: string; key: string; label: string; minAge: number | null; maxAge: number | null }

interface ResolvedSet {
  id: string
  key: string
  kind: SetKind
  levels: Level[]              // sorted by displayOrder ascending (slowest → fastest)
  ageGroups: AgeGroup[]
}

interface CutLookup {
  // Caller pre-indexes DB rows by (ageGroupId, eventDistance, eventStroke, course, sex, levelId)
  get(key: {
    ageGroupId: string; eventDistance: number; eventStroke: Stroke
    course: Course; sex: Sex; levelId: string
  }): number | undefined   // hundredths
}
```

Signatures:

```ts
// Age on a given date, full years.
function ageOnDate(birthDate: string, onDate: string): number

// Age group within one set, by matching min_age/max_age to the swimmer's age on the meet's first day.
// Returns null if the swimmer is outside every bracket for that set.
function ageGroupForSwimmer(birthDate: string, meetStartDate: string, set: ResolvedSet): AgeGroup | null

// For a `levels` set: highest level the pb clears + next cut + gap + percent.
interface LevelsResult {
  reached: Level | null
  next: { level: Level; cutHundredths: number; secondsAway: number; percentAway: number } | null
}
function cutsForLevelsSet(input: {
  pbHundredths: number
  ageGroup: AgeGroup
  eventDistance: number
  eventStroke: Stroke
  course: Course
  sex: Sex
  set: ResolvedSet   // kind === "levels"
  cuts: CutLookup
}): LevelsResult

// For a `qualifying` set: qualified yes/no + gap to the single cut.
interface QualifyingResult {
  cut: { level: Level; cutHundredths: number } | null
  qualified: boolean
  secondsAway: number | null
  percentAway: number | null
}
function cutsForQualifyingSet(input: {
  pbHundredths: number
  ageGroup: AgeGroup
  eventDistance: number
  eventStroke: Stroke
  course: Course
  sex: Sex
  set: ResolvedSet   // kind === "qualifying"
  cuts: CutLookup
}): QualifyingResult

// Convenience for the Times board and Times tab: per swimmer, the N closest "next things" across all events
// and all applicable sets. For `levels` sets this is the next-cut gap; for `qualifying` sets this is
// the gap-to-qualify. Only events the swimmer has a PB in are considered. Ranked by percent.
interface FocusEvent {
  setId: string
  eventDistance: number; eventStroke: Stroke; course: Course
  label: string                      // e.g. "0.83 s to A" or "0.42 s to WAG"
  secondsAway: number; percentAway: number
}
function focusEventsForSwimmer(input: {
  pbsByEvent: Array<{ eventDistance: number; eventStroke: Stroke; course: Course; pbHundredths: number }>
  swimmer: { sex: Sex; birthDate: string }
  meetStartDate: string              // used only to pick the age group within each set
  sets: ResolvedSet[]                // every set the caller wants considered
  cutsBySet: Map<string, CutLookup>  // setId → lookup
  n?: 2 | 3                          // default 3
}): FocusEvent[]

// Everyone aging up within N days in a given set. Returns swimmerId + current age group + next age group + birthday date.
function agingUpSoon(input: {
  swimmers: Array<{ id: string; birthDate: string }>
  set: ResolvedSet
  today: string
  windowDays?: number                // default 60
}): Array<{ swimmerId: string; current: AgeGroup; next: AgeGroup; birthday: string }>
```

Inputs: all times are integer hundredths; dates are ISO `YYYY-MM-DD`; the caller has already resolved which sets are applicable on the meet date (via `standard_sets.valid_from/valid_to`) and pre-indexed cuts into `CutLookup`. The function does equality on `(ageGroupId, eventDistance, eventStroke, course, sex, levelId)`.

Rules baked in:
- DQ swims don't appear in `pbHundredths` — SQL filters them out. The pure function trusts its input.
- Practice swims don't appear either (ADR 0045 + `swim_type = 'meet'` filter).
- Course is a caller choice per call; the function doesn't cross courses.
- "Percent gap" = `(pb - cut) / pb * 100`. The mock uses this (e.g., "0.86 s to BB (2.2%)").
- `focusEventsForSwimmer` ranks by smallest percent gap across every event AND every set. A swimmer may have their top focus in USA Swimming for one event and in SCS for another.
- `agingUpSoon` is per-set because age brackets are per-set: a swimmer might age up in USA Swimming (10U → 11-12 at age 11) but not in an SCS set whose brackets differ.

## Phases

Each phase is small enough to merge independently and test in the browser. Phase numbering matches the user's spec. Every phase closes with `pnpm typecheck`, `pnpm lint`, the scoped test suites, and a browser click-through of the acceptance checks.

### Phase 0 — Prepare data folder, then stop

- Create `data/time-standards/source/` with a `README.md` explaining what files go here and the expected format (USA Swimming's published PDF or XLSX with age group, sex, event, course, cut level, time). SCY + LCM (+ SCM if present) all go here. If the publication is one combined file, drop that; if separate, drop SCY first, then LCM.
- Create `data/time-standards/parsed/` with its own README describing the committed intermediate CSV shape (one row per standard: `standard_set,season_start_year,standard_name,event_distance,event_stroke,course,sex,age_group,cut_time_hundredths`).
- `.gitignore`: ignore `data/time-standards/source/` (raw files are copyrighted and may be large). Explicitly track `data/time-standards/parsed/` so prod can seed from committed CSVs without the originals.
- The phase 1 import script runs in two modes:
  - `--parse data/time-standards/source/<file>`: reads raw → writes `data/time-standards/parsed/<set>-<season>-<course>.csv` (deterministic, review-friendly diffs).
  - `--load data/time-standards/parsed/<file>.csv`: reads parsed CSV → upserts `motivational_standards` rows. Idempotent. Prod runs this against committed CSVs only.
- No code, no migrations in phase 0. Stop and hand off to Hector to drop the raw files in.

**Files touched:** `data/time-standards/source/README.md`, `data/time-standards/parsed/README.md`, `.gitignore`.
**Click to check:** `ls data/time-standards/source/` and `ls data/time-standards/parsed/` — both paths exist; `.gitignore` entry present.

### Phase 1 — Data layer: schema + standards parser + import

Migrations (one per logical change, so each is reviewable):

1. Drop `motivational_standards` + `motivationalStandardNameEnum`. Create `standard_sets`, `standard_set_levels`, `standard_set_age_groups`, `standard_cuts`, `standard_cuts_audit`.
2. Seed the `usa-swimming` standard set + its 6 levels (B..AAAA, `display_order` 1..6) + 5 age groups (10-under: min null max 10; 11-12: min 11 max 12; etc.). Custom SQL migration.
3. `meets` rename `meet_date` → `start_date`, add `end_date` + CHECK, backfill.
4. `meets.standard_set_id` — add nullable, backfill every row to the `usa-swimming` set, set NOT NULL.
5. `meet_entries` table.
6. `meet_swims.is_dq` column + nullable time + CHECK.

Shared Zod:
- **Do not touch** `AgeGroupSchema` or `ageToGroup()` — they stay on the legacy 6-value enum, used by ISL/club leaderboards and golf-score trends.
- **Do not create** `MotivationalAgeGroupSchema` — the previous plan's fork is replaced by per-set DB rows.
- New schemas in `packages/shared/src/schemas/standards.ts`: `StandardSetKindSchema` (`levels` | `qualifying`), `StandardSetSchema`, `StandardSetLevelSchema`, `StandardSetAgeGroupSchema`, `StandardCutSchema`, response envelopes for `/coach/standards`.
- New schema `CreateMeetEntryBodySchema`, `MeetEntryResponseSchema`.
- Extend meet schemas: rename `meetDate` → `startDate`, add `endDate`, add `standardSetId: string` (UUID) across every meet response/request schema.

Standards parser + loader (two modes, one script):
- `apps/api/scripts/import-standards.ts`
  - `--parse <file> --set-key=usa-swimming` → parses all three courses out of the one PDF and writes three CSVs under `data/time-standards/parsed/`: `usa-swimming-2024-2028-scy.csv`, `usa-swimming-2024-2028-scm.csv`, `usa-swimming-2024-2028-lcm.csv`. The `valid_from` / `valid_to` live on the `standard_sets` row already seeded by the migration — the CSVs don't carry them.
  - `--load <file>.csv` → validates with Zod, resolves `set_key` → `standard_sets.id`, resolves `level_name` → `standard_set_levels.id`, resolves `age_group_key` → `standard_set_age_groups.id`, upserts `standard_cuts`. Idempotent. Fails loudly if the set, level, or age-group key doesn't exist (the set must be seeded by a migration first).
- Invoked by `pnpm --filter api standards:parse` and `pnpm --filter api standards:load`.

CSV header (unchanged shape, FK keys instead of free-text values):

```
set_key,level_name,age_group_key,event_distance,event_stroke,course,sex,cut_time_hundredths
```

`valid_from_year` / `valid_to_year` columns from the previous draft are **removed**; they're on `standard_sets`.

Parser constraints baked in for the 2024-28 USA Swimming PDF (Hector confirmed from the dropped source):

- **Three courses, one PDF.** Approximate page ranges: SCY pp 1-4, SCM pp 4-8, LCM pp 8-12. Course boundary detection by page header, not hard-coded page numbers.
- **Row layout:** Girls cuts on the left (`B BB A AA AAA AAAA`), event name in the middle, Boys cuts on the right in **reverse** order (`AAAA AAA AA A BB B`). The parser reads both sides and flips the Boys side before emitting.
- **Trailing `*` on most times.** Strip before parsing to hundredths. (The `*` marks the USA Swimming "no faster than" variant on some years; semantically we treat it as the same cut.)
- **Skip relay rows.** Event names `FR-R` and `MED-R` are relays. Some wrap onto a second line (e.g., `200 MED-R` on line 1, `SCY` on line 2); the parser must join wrapped lines before deciding to skip.
- **Missing cells are not errors.** 10 & under has no 1000 / 1650, no 200 Back / Breast / Fly, no 400 IM. Emit only rows that exist in the PDF; never invent zeros or placeholders.
- **Age-group blocks:** one block per `(age_group, course)`. Row count per girls block = row count per boys block (same events). Validated as a post-parse sanity check — if they diverge, fail with a clear message.

Backend route updates:
- Every PB query gets `AND is_dq = false`. Spotted during phase 1: `parentProgress.ts:289`, `coachSwimmers.ts:1127,1736`.
- `swum_on` range validator updated in `meets.ts`, `coachSwimmers.ts` (create and batch).

Tests:
- Migration smoke test: `pnpm db:test:reset` then `pnpm db:test:migrate` runs clean.
- Integration test for the standards import script: load one small seed file, assert row count and a known lookup.
- Update every fixture flagged in the blast-radius table.
- `ageToGroup` unit tests rewritten for new boundaries.

**Files touched:** migrations, `ageGroup.ts`, `schemas/meets.ts`, `schemas/leaderboard.ts` (re-export), `schemas/standards.ts` (new), `coachSwimmers.ts`, `meets.ts`, `parentProgress.ts`, `coachLeaderboard.ts`, `scoreHistory.ts` (if touched), `golfScoreTrends.ts` (if group boundaries affect it), many test files.

**API routes:** none new (internal update script only).

**Click to check:**
- Run `pnpm db:test:reset && pnpm db:test:migrate` — clean. After seed migration, `SELECT key, name, kind, valid_from, valid_to FROM standard_sets;` returns one row (`usa-swimming`, `levels`, `2024-09-01`, `2028-08-31`), and `SELECT COUNT(*) FROM standard_set_levels WHERE standard_set_id = ...` is 6, `standard_set_age_groups` count is 5.
- Run `pnpm --filter api standards:parse -- --file data/time-standards/source/usa-swimming-2024-2028-motivational-standards.pdf.pdf --set-key usa-swimming`. Three CSVs appear under `data/time-standards/parsed/`.
- For each CSV, girls row count equals boys row count per age group (sanity invariant).
- Run `pnpm --filter api standards:load` for each of the three CSVs. Count rows in `standard_cuts`.
- Spot-check lookups (join through the new tables; these are the acceptance values from the dropped PDF):
  - 10 & under girls, 50 FR, SCY, B = 39.79 (3979 hundredths)
  - 11-12 boys, 100 BK, SCY, AAAA = 59.49 (5949 hundredths)
  - 17-18 girls, 1500 FR, LCM, AAAA = 17:30.69 (105069 hundredths)
- Open an existing meet detail page — dates still render, no 500, meet's `standard_set_id` is backfilled to USA Swimming.
- Create a swim with `isDq: true` and no time — it appears in the list rendering as "DQ" and doesn't change the PB. Create one with `isDq: true` + a time — renders as "DQ · 34.12".
- Load the Master board — still shows the USA Swimming level badges (behavior unchanged; data path rewritten to go through `standard_sets`).

### Phase 2 — Cut logic + unit tests

- Write `packages/shared/src/lib/cuts.ts` with the 7 functions above.
- Each function gets ≥ 3 unit tests: happy path, boundary, null case.
- `ageOnDate`: spans birthday, pre-birthday, leap-day edge case.
- `meetDayAgeGroup`: swimmer who ages up during the meet still uses start-of-meet age.
- `focusEvents`: ties broken deterministically (smallest percent; if equal, shorter event first).
- `agingUpSoon`: window boundary (birthday on day N, on day N+1, outside window).

**Files touched:** `packages/shared/src/lib/cuts.ts` (new), `packages/shared/src/__tests__/cuts.test.ts` (new), `packages/shared/src/index.ts` (barrel export).

**API routes:** none.

**Click to check:** `pnpm --filter shared test` — all green.

### Phase 3 — Meets rework: new meet, meet results, enter times (mocks 5, 6, 3)

Meet create form moves from the inline button in `CoachMeetsContent` to a dedicated page `/coach/meets/new` matching mock 5. Fields: name, first day, last day, course (SCY/SCM/LCM segmented), **standard set dropdown** (reads active `standard_sets` where `today BETWEEN valid_from AND valid_to`; defaults to `usa-swimming`; the list grows as SCS and ISL sets land), who's swimming checklist with league label per swimmer.

- Server page `app/coach/meets/new/page.tsx` → `content/CoachNewMeetContent/`.
- Server action: POST `/coach/meets` (date-range body + `standardSetId`), then POST `/coach/meets/:id/entries` for each checked swimmer in one call.
- "Distances you'll be able to enter" chips are computed client-side from the selected course — static list per course.
- The meet edit flow (via the existing "Edit meet" link on the detail page) also exposes the standard-set dropdown so Jason can change the set for a meet he already created.

Meet detail page `/coach/meets/[id]` becomes the results-by-swimmer view from mock 6. Not grouped by event. Each swimmer card shows every entered event, level chip (from the meet's standard set), PB/cut chips, and 2-3 focus events (also from the meet's set only — the swimmer Times tab is where side-by-side across sets lives).

- Edit/delete per swim lives behind a tap on the event row (modal or detail drawer) — no row-level buttons.
- Date in the header renders via `formatDateRange` ("Dec 6 to 7"), never ISO.
- Filter pills: All / New cuts / PBs. Client-only filter.
- "Ages as of Dec 6" subheader (mock 6) renders the meet's `startDate`.

Enter times screen `/coach/meets/[id]/enter` matches mock 3. One swimmer at a time; "Still to enter" pill strip across the top from `meet_entries` minus swimmers who already have ≥ 1 swim at this meet. Per event: 3-box typed input (existing `TimeInput` component), DQ button, live PB and cut chips computed on the client from the shared cut functions against the **meet's standard set only** (for simplicity; multi-set chips on this screen would be too busy).

- "Save, next swimmer" batches that swimmer's rows → POST `/coach/meets/:id/swims` (existing batch endpoint, now carrying `isDq`).
- The pill strip advances to the next unentered swimmer.
- `TimeInput` component already exists at `apps/web/src/components/TimeInput/TimeInput.tsx` — reuse as-is.

**Files touched:**
- `app/coach/meets/new/page.tsx` (new), `content/CoachNewMeetContent/` (new folder with `.tsx`, `actions.ts`, `index.ts`).
- `content/CoachMeetDetailContent/CoachMeetDetailContent.tsx` — rewrite to group by swimmer; drop the current event-grouped layout.
- `content/CoachMeetDetailContent/actions.ts` — extend for DQ and entries.
- `app/coach/meets/[id]/enter/page.tsx` (new), `content/CoachEnterTimesContent/` (new folder).
- `content/CoachMeetsContent/CoachMeetsContent.tsx` — remove inline create, link to `/coach/meets/new`.
- Tests: update `meetsUI.test.tsx`, `meetDetailPending.test.tsx`, `meetDetailEntry.test.tsx`, `addSwimForm.test.tsx`; add tests for new meet form, enter-times flow, DQ chip.

**API routes (new):**
- `POST /coach/meets/:id/entries` (batch replace list of entrants).
- `GET /coach/meets/:id/entries` (list).
- `PATCH /coach/meets/:id/swims/:swimId` to toggle `isDq` on an existing swim — or reuse the existing swim PATCH on `coachSwimmers` with `isDq` in the body.

**Click to check:**
- Create a 2-day meet with 4 swimmers checked. Header renders "Dec 6 to 7".
- Open enter-times, type a time under the existing PB — chip says "New PB, down X". Type a time over the existing PB — chip says "Up X · PB stays Y".
- Tap DQ on a swim, save, open meet detail — chip says "Disqualified · doesn't count toward PBs or cuts", and the PB on the Times tab is unchanged.
- Advance through all swimmers; the strip empties, the meet detail shows "all swimmers entered".

### Phase 4 — Swimmer Times tab + progress section (mock 2)

Update the Times tab on `/coach/swimmers/[id]` so each event shows the best time plus **one row of chips per applicable standard set, side by side**. For a swimmer with USA, SCS 8&U, and ISL applicable, an event card shows three rows: USA (level chip + next-cut gap bar), SCS 8&U (qualified/not + gap), ISL (qualified/not + gap). Sets whose age brackets don't contain the swimmer are omitted (e.g., a 12-year-old doesn't see SCS 8&U).

- "Next cut" progress bar (levels sets only): fill percent = `(seconds dropped from previous cut) / (gap between cuts) * 100`.
- Qualifying sets show a boolean badge ("Qualified JAG") or a gap chip ("0.42 s to WAG") — no bar.
- "Aging up" chip per set: reads from `agingUpSoon` for that set. A swimmer can be aging up in multiple sets at different dates (USA at 11, SCS at 9), rendered as stacked chips.
- Meet-history table per event already exists in principle (list of swims); extend with a "+PB" or "+Cut (USA BB)" badge per row — the cut badge names the set.

Parent progress page gets the same section but read-only (no "Edit goal" button — practice goals are out of scope).

**Files touched:**
- `content/CoachSwimmerDetailContent/CoachSwimmerDetailContent.tsx` — rewrite `TimesPane` (lines 308-431).
- `content/CoachSwimmerDetailContent/EventCard.tsx` (new sub-component — single-page use, lives in the content folder).
- `content/SwimmerProgressContent/SwimmerProgressContent.tsx` — add chart section for per-event trend.
- `content/ParentSwimmerProgressContent/ParentSwimmerProgressContent.tsx` — same chart section, no edit affordances.
- Tests: new per-component tests for chip rendering, next-cut bar math, aging-up chip.

**API routes:**
- `GET /coach/swimmers/:id/standards-view` — returns `{ bests, perSet: Array<{ set, resultsByEvent, agingUp }> }`. Reuse the existing bests query and run the cut logic server-side for every currently-valid set that contains the swimmer, so the client gets one pre-computed payload for all sets.
- Parent mirror: `GET /swimmers/:id/standards-view`.

**Click to check:**
- Open Lily M. Times tab — 50 Free card shows "34.12" and (phase 1 ships only USA Swimming) a single row: "BB" chip + "0.83 s to A" progress bar.
- Seed a second set locally (manual INSERT for test) — the card gains a second row with that set's chip. No code change required.
- Open her progress page — chart renders with cut lines labeled; cut lines come from the meet's standard set.
- A swimmer with a birthday 45 days away shows the "aging up" chip for USA Swimming; one with a birthday 90 days away does not.

### Phase 5 — `/coach/times` board (mock 1)

- Route `app/coach/times/page.tsx` → `content/CoachTimesBoardContent/`.
- Server-side: call `GET /coach/times-board` which returns three lists: `closestToCut` (ranked by percent), `agingUpSoon` (within 60 days), and a minimal meets list ("Winter Invite · Dec 6 · SCY · 10 of 14 entered").
- Three summary cards: new cuts this season, swimmers within 1s of a cut, PBs at the latest meet.
- League filter pills (All / Club Swim / Seahawks) wired to the existing league-membership model (`league_registrations`).
- Add "Times & cuts" to `CoachNav` — bottom-tab or More-sheet depending on priority. Suggestion: More-sheet above "Meets", since this is the coach's regular dashboard for times.

**Files touched:**
- `app/coach/times/page.tsx` (new), `content/CoachTimesBoardContent/` (new).
- `components/CoachNav/CoachNav.tsx:26-42` — add the nav entry.
- Tests: snapshot/smoke on the board, filter-pill interaction, empty-state copy ("No swimmers within 1 s of a cut yet").

**API routes:**
- `GET /coach/times-board?league=club|summer_league|all` — returns the three lists above.

**Click to check:**
- Hit `/coach/times`, see Lily M. closest to A (0.83 s).
- Toggle league filter — list shrinks.
- Change a swimmer's PB via meet entry — board updates on next load.

### Phase 6 — `/coach/standards` view and edit with audit (mock 4)

- Route `app/coach/standards/page.tsx` → `content/CoachStandardsContent/`.
- Top-level **set selector** (reads `standard_sets`; phase 1 shows only USA Swimming). The filter line below is set-aware:
  - `levels` set: course dropdown + age-group dropdown (values come from `standard_set_age_groups` for the selected set).
  - `qualifying` set: course dropdown + age-group dropdown; the table collapses to a single column since there's one level.
- Table: rows = events present in the cut data; columns = level names from `standard_set_levels` in `display_order`. Columns are set-aware (B/BB/A/AA/AAA/AAAA for USA; the single qualifying level name for SCS/ISL sets).
- Header shows the selected set's `valid_from` / `valid_to` as "Standards valid Sep 1, 2024 to Aug 31, 2028" so Jason knows when the data expires.
- Tap a cell → inline edit (or small modal) → PATCH endpoint writes new value AND writes a `standard_cuts_audit` row in the same transaction.
- No "Import CSV" / "Copy last season" buttons (out of scope per README).
- Page is coach-only (`requireCoach` middleware on every endpoint).

**Files touched:**
- `app/coach/standards/page.tsx`, `content/CoachStandardsContent/` (new).
- `components/CoachNav/CoachNav.tsx` — add "Standards" to the More sheet, below Meets.
- Tests: edit-with-audit integration test (transactional write both rows), coach-only access test, parent attempt returns 403, set-selector switches the column headers correctly (fixture with two seeded sets).

**API routes:**
- `GET /coach/standards/sets` — list available sets (id, key, name, kind, valid_from, valid_to).
- `GET /coach/standards?setKey=usa-swimming&course=scy&ageGroupKey=10-under` — cut rows for a (set, course, age group).
- `PATCH /coach/standards/:cutId` — body: `{ cutTimeHundredths: number, reason?: string }`. Writes audit row atomically.

**Click to check:**
- Open `/coach/standards` as coach. Change the 50 Free B cut from 36.99 to 37.00. Reload — change persists.
- Open the database: audit row has `previous_cut_hundredths = 3699`, `new_cut_hundredths = 3700`, `changed_by` matches.
- Attempt to visit as a parent account — 403.

### Phase 7 — Hy-Tek results import with preview

- Add an "Import results" button to the meet results page (`/coach/meets/[id]`), next to "Enter times". **Not** on the enter screen — the enter screen stays typed-only.
- Hy-Tek `.cl2` or `.hy3` format: server-side parser (the parser is non-trivial and we want logging).
- `POST /coach/meets/:id/swims/import-preview` — body: raw file. Response: `{ rows: ImportRow[], warnings: string[], unmatchedSwimmers: string[] }`. Nothing saved.
- Preview screen (its own route `/coach/meets/[id]/import` so the raw file upload has somewhere to land): table of parsed rows with inline edit for DQ, event, time; checkbox per row ("include"). Unmatched-swimmer rows get a dropdown to pick an existing swimmer or skip.
- `POST /coach/meets/:id/swims/import` — body: approved rows. Saves in one transaction via the existing batch insert.

**Files touched:**
- `apps/api/src/lib/hytek.ts` (new) — parser.
- `apps/api/src/routes/meets.ts` — two new routes.
- `content/CoachMeetDetailContent/CoachMeetDetailContent.tsx` — add the "Import results" button next to "Enter times".
- `app/coach/meets/[id]/import/page.tsx` (new), `content/CoachImportResultsContent/` (new) — preview + commit flow.
- Tests: parser unit tests against 2-3 sample files; integration test for import-preview → import round-trip.

**API routes:**
- `POST /coach/meets/:id/swims/import-preview`
- `POST /coach/meets/:id/swims/import`

**Click to check:**
- Upload a sample Hy-Tek file. Preview shows all parsed rows. Edit one time, uncheck one row, map one unmatched swimmer, save. Meet detail shows the saved rows.
- Upload a file with a bad row — only that row flags, the rest save cleanly.

## Risks

- **Multi-set schema is more moving parts.** Four new tables instead of one. The payoff is that SCS and ISL land as pure data (seed migration + CSV), not code changes. Risk is that the Master board rewrite (`highestStandard` → dynamic level-ordering by `display_order`) introduces subtle behavior changes. Mitigation: before migrating, snapshot the Master board output for a known swimmer set, then assert the same output after migrating.
- **Legacy `AgeGroupSchema` stays.** ISL/club leaderboards and golf-score trends keep the 6-value enum. Standards use per-set DB age-group rows. Risk is that a future developer tries to feed `ageToGroup()` into standards matching — they'll hit a type error at the cut-logic boundary because cuts take an `AgeGroup` object, not a string. Keeps the two worlds apart.
- **Set expiration.** A set's `valid_to` can pass silently if nobody loads a replacement. Mitigated by the "Later" section cron and by the /coach/standards header surfacing the validity dates.
- **ADR 022/032 locked-identity trigger.** Our new `is_dq` column is not identity, so updates are fine. But any future change to `swimmer_id` on a meet swim (e.g., the Hy-Tek "reassign unmatched" flow) must go through the merge handler, not a raw UPDATE. We won't do that in phase 7.
- **Meet-date rename.** The rename `meet_date → start_date` touches 20+ files. We'll script the rename via `pnpm db:generate --custom` + find-and-replace in a single commit per package, but it's a wide diff that needs careful eyes.
- **Standards edit races.** If two coaches edit the same cut at the same time, last-write-wins. Fine for a feature with one coach today; note it in an ADR amendment if we grow coaches.
- **Hy-Tek format variance.** The `.hy3` format has sub-formats and vendor variants. Phase 7 should start with the exact format Jason gets from his meets and expand from there. Ship with 2-3 sample files committed under `data/time-standards/sample-results/`.
- **Audit on standards edits.** The audit table never shrinks. Not a problem at Jason's scale; if we grow, add a retention policy.

## Decisions (resolved)

1. **Standards are multi-set from day one.** Replace `motivational_standards` with `standard_sets` + `standard_set_levels` + `standard_set_age_groups` + `standard_cuts` + `standard_cuts_audit`. Phase 1 seeds only `usa-swimming`; SCS 8&U, SCS championship, and ISL land as later data-only migrations once their sheets arrive.
2. **Set kinds:** `levels` (USA Swimming: ordered B/BB/A/AA/AAA/AAAA; level badge + next cut + gap) and `qualifying` (SCS JAG/WAG/SumAG and 8&U: single level; qualified yes/no + gap). Cut logic branches on kind.
3. **Age groups are per-set,** not a global enum. The previously-planned `MotivationalAgeGroupSchema` is NOT created. The legacy `AgeGroupSchema` / `ageToGroup` stay untouched for ISL/club boards and golf-score trends.
4. **Levels are per-set,** not a global enum. `standard_set_levels.display_order` defines "faster" so cut logic sorts without hard-coding tier names.
5. **Validity on the set, as dates.** `standard_sets.valid_from` and `valid_to` are `date` columns (not integer years) so SCS's Sep-to-Aug cycle fits cleanly. Lookup for a swim on date `D`: `WHERE valid_from <= D <= valid_to`. For a mid-period amendment, insert an overlapping row keyed by `(key, valid_from)` and pick the largest `valid_from <= D` containing `D`.
6. **Courses:** the 2024-28 USA Swimming PDF bundles all three (SCY pp 1-4, SCM pp 4-8, LCM pp 8-12). Import all three in one run.
7. **Meets carry a `standard_set_id`.** NOT NULL, defaults to USA Swimming on the new-meet form. Used by the meet entry / results screens for chips. The swimmer Times tab ignores it and shows all applicable sets.
8. **Meet date rename:** hard rename `meetDate` → `startDate`; add `endDate`. No alias.
9. **New meet form:** dedicated `/coach/meets/new` page.
10. **`/coach/times` nav placement:** More sheet, above Meets.
11. **DQ:** soft flag `is_dq boolean`, `time_hundredths` nullable only when DQ, CHECK `is_dq OR time_hundredths IS NOT NULL`. Every PB and cut query filters `is_dq = false`.
12. **Hy-Tek sample file:** Hector will drop one before phase 7.

## Later (not building now)

- **Expiration reminder cron.** A daily job that scans `standard_sets` and emails Hector when any set's `valid_to - today <= 14 days`, so there's time to find the next publication and load it before cuts go stale. Shape: scheduled task (same pattern as the existing lesson reminders), reads `standard_sets`, writes one email per set to `lesson_email_outbox` with a new event type. Not building in phases 1-7.

## Phase 1 progress (resume marker)

**Status: Phase 1 complete.** All six resume-plan items done; `pnpm typecheck`, `pnpm lint`, `pnpm test` (1880 unit tests), `pnpm test:integration` (646 tests), and `pnpm --filter web build` all pass. Standards loaded into dev DB (54322) and test DB (54422) — both report 2,892 rows in `standard_cuts`.

Later-phase work still ahead: cut logic + unit tests in `packages/shared` (Phase 2), new-meet / meet-detail / enter-times UI (Phase 3), swimmer Times tab rewrite (Phase 4), `/coach/times` board (Phase 5), `/coach/standards` admin (Phase 6), Hy-Tek import (Phase 7).

### Phase 1 close-out commits (on top of `wip: phase 1 in progress`)

- `chore: enforce LF line endings via .gitattributes`
- `chore(api,web): finish meets rename and DQ shape through consumers`
- `feat(api): filter DQ and non-meet swims from every PB and cut query`
- `feat(api): enforce swum_on BETWEEN start_date AND end_date`
- `feat(api): point Master board at standard_cuts via the usa-swimming set`
- `test: update fixtures for start/end dates and meetStartDate rename`

### Previous WIP context (preserved for history)

### Committed on this branch (on top of dev)

- `2592d7f` docs: time standards mocks
- `8c46ae2` docs: time standards plan
- `c3bc323` chore: phase 0 time-standards data folders
- `3b6c9ab` docs: amend time-standards plan for USA Swimming 2024-28 quad
- `dd8c980` docs: amend time-standards plan for multi-set standards
- `69377c8` feat(db): multi-set standards schema + meets date range + meet_swims DQ flag
  - Migrations `0101_standards_and_meet_entries_tables.sql`, `0102_seed_usa_swimming_standard_set.sql`, `0103_meets_start_end_dates.sql`, `0104_meet_swims_is_dq.sql`. All custom SQL, applied cleanly on the test DB.
  - `apps/api/src/db/schema.ts` reflects the final state (new tables, meets renamed, meet_swims DQ-aware).
  - Snapshots 0101-0104 patched by `scripts/patch-standards-snapshots.py` so each one matches the real DB state after that migration. `pnpm db:generate` confirmed no schema drift.
- (anticipated) `wip: phase 1 in progress` — the uncommitted work below lives on this branch too; typecheck is intentionally red.

### Uncommitted (becomes "wip: phase 1 in progress")

Shared Zod — **done**:
- `packages/shared/src/schemas/meets.ts` fully rewritten:
  - `MeetResponseSchema`, `CreateMeetBodySchema`, `MeetWithSwimsResponseSchema`, `PatchMeetBodySchema` use `startDate` + `endDate` (endDate optional on create/patch).
  - `MeetSwimResponseSchema`, `MeetDetailSwimResponseSchema`, `CreateMeetSwimBodySchema`, `CreateMeetSwimsBatchRowSchema`, `PatchMeetSwimBodySchema` all gained `isDq: boolean` and `timeHundredths: nullable`. `timeString` is required unless `isDq === true` (refine).
  - Joined swim-response `meetDate` renamed to `meetStartDate`.
  - `PersonalBestSchema` and `ParentPersonalBestSchema` keep `timeHundredths: z.number().int()` (PBs are never DQ by construction). `ParentPersonalBestSchema.meetDate` renamed to `meetStartDate`.
  - **Not yet created**: `packages/shared/src/schemas/standards.ts` (StandardSet/Level/AgeGroup/Cut schemas). Deferred to post-cleanup commit.

API routes:
- `apps/api/src/routes/meets.ts` — **fully rewritten**. All `meetDate` references gone; handles `startDate`/`endDate`/nullable `timeHundredths`/`isDq`; new `swimTimeDisplay()` helper renders "DQ" / "DQ · M:SS.HH" / "M:SS.HH". Batch validator accepts `isDq` rows with null time; duplicate detection skipped for DQ rows; `swumOn >= startDate` check retained (range check is a later commit).
- `apps/api/src/lib/scoreHistory.ts` — **done**. PB walk filters `isNotNull(meetSwims.timeHundredths)`; added `isNotNull` to the drizzle import.
- `apps/api/src/routes/coachSwimmers.ts` — **partial**:
  - `toSwimResponse()` signature updated to accept nullable `timeHundredths` + `isDq`; returns new shape with `meetStartDate` and renders DQ.
  - `GET /:id/meet-swims`: select list updated (`isDq` added, `meetStartDate` joined); PB query gains `isNotNull(timeHundredths)` filter.
  - `POST /:id/meet-swims`: handles optional `timeString`, `isDq`, meet column rename `startDate`.
  - **`PATCH /:id/meet-swims/:swimId` NOT updated.** Still references `meets.meetDate` on two lines and doesn't pass `isDq` or the new nullable shape. Ship-blocker for green typecheck.

Not touched at all:
- `apps/api/src/routes/parentProgress.ts` — one query selects `meets.meetDate`; PB response field names still `meetDate` (schema expects `meetStartDate`). ~2 edits.
- `apps/api/src/__tests__/integration/*.test.ts` — 6 files with fixture errors (`accountDeletionRealFlows`, `coachSwimmerMerge`, `leaderboard`, `parentPersonalBests`, `parentSummary`, `scoreHistory`): need `meetDate → startDate`, add `endDate`, add `isDq` where meet-swim fixtures are inserted.
- `apps/web/src/content/CoachMeetsContent/CoachMeetsContent.tsx` — renders `meet.meetDate` on 2 lines.
- `apps/web/src/content/CoachSwimmerDetailContent/AddSwimForm.tsx` — posts `meetDate` in a create-meet action.
- `apps/web/src/content/CoachMeetDetailContent/*` — reads `meetDate`.
- `apps/web/src/__tests__/{addSwimForm,meetsUI,meetDetailPending,meetDetailEntry}.test.tsx` — 4 fixture files; each has many `meetDate: "..."` lines that need `startDate` + `endDate`, and swim fixtures need `isDq` + possibly `meetStartDate`.
- `apps/api/src/routes/leaderboard.ts` and `apps/api/src/routes/coachLeaderboard.ts` — Master board still reads `motivationalStandards` (old table). Deliberately left alone: the old table is empty and the Master board returns "no standards" today anyway. Separate "Master board rewrite" commit later; schema.ts still exports `motivationalStandards` so this compiles.

Parser + loader — **script written, parser has a bug**:
- `apps/api/scripts/standardsImport.ts`: two modes (`--parse` reads PDF via `pdftotext -raw`, emits CSVs; `--load` upserts a CSV into `standard_cuts`). Script uses `REPO_ROOT` computed from `import.meta.url` so it runs from any cwd.
- Spot-check acceptance values baked into the parser's self-check (five values the user provided).
- **Known bug**: on first run against `data/time-standards/source/usa-swimming-2024-2028-motivational-standards.pdf` it emitted only 72 cuts (SCY 13-14: 12, SCY 15-16: 12, SCY 17-18: 24, SCM 13-14: 12, LCM 13-14: 12). 10-under and 11-12 blocks produced zero rows. Only 1 of 5 spot checks passed (15-16 girls 200 BR SCY AAAA = 2:19.49 ✓).
- Likely cause: the block-processing outer loop breaks on mid-block page boundaries incorrectly, or the token-accumulation inner loop drops rows that wrap across the page-footer / page-header boundary. The `10 & under Girls Event 10 & under Boys` header regex has been verified visually to match the exact PDF line — not a regex issue. Needs tracing on actual tokens for the 10-under block before the fix.

Generated CSVs (currently reflect the buggy parser output, committed anyway so the shape is reviewable):
- `data/time-standards/usa-swimming-2024-2028.csv` — combined, 72 rows (BAD, should be hundreds).
- `data/time-standards/usa-swimming-2024-2028-review.csv` — PDF-layout review CSV (course, age_group, girls_B..girls_AAAA, event, boys_AAAA..boys_B).
- `data/time-standards/parsed/usa-swimming-2024-2028-{scy,scm,lcm}.csv` — per-course CSVs.

### DB state

- **Test DB (port 54422)**: migrations 0001..0104 applied. `standard_sets` has 1 row (`usa-swimming`), `standard_set_levels` 6 rows, `standard_set_age_groups` 5 rows, `standard_cuts` **empty** (never loaded — parser bug blocks load). `motivational_standards` still present and empty (old table untouched).
- **Local dev DB (port 54322)**: UNTOUCHED. No new migrations applied. To sync: `pnpm db:migrate` from the repo root once the test DB state is confirmed good.

### Resume plan (post context-clear)

1. **Fix the parser.** Add a `--debug-age-group 10-under` flag that dumps the first N tokens the block loop sees, run it, find the drop, fix. Rerun until all 5 spot checks pass and totals look right (roughly 1,500+ cuts across the three courses). Commit parser + regenerated CSVs as "feat(standards): parser + loader + USA Swimming 2024-28 CSVs".
2. **Load the CSVs** via `pnpm --filter api exec tsx scripts/standardsImport.ts --load --file data/time-standards/parsed/usa-swimming-2024-2028-{course}.csv` for each course. Confirm `SELECT COUNT(*) FROM standard_cuts` matches combined CSV row count.
3. **TS cleanup commit** "chore(api,web): wire meets rename and DQ shape through consumers": finish `coachSwimmers.ts` PATCH, `parentProgress.ts` rename, 6 API integration tests, 4 web content files, 4 web test fixtures. Verify `pnpm typecheck` green.
4. **is_dq filter commit** — add explicit `AND is_dq = false` to every PB query site (even where `isNotNull(timeHundredths)` already covers it, for explicit intent).
5. **swum_on range commit** — replace `swumOn >= startDate` with `swumOn BETWEEN startDate AND endDate` in `routes/meets.ts` and `routes/coachSwimmers.ts`.
6. **Run `pnpm test:integration`** against the test DB and the full `pnpm typecheck && pnpm lint && pnpm --filter web build` before handing Phase 1 off.
