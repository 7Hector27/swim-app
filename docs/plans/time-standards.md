# Time standards and cuts

Status: draft.
Owner: Hector.
Related: `docs/mocks/time-standards/README.md` (overrides this plan where they disagree).

## Why

Jason wants to see, for every swimmer, their current USA Swimming motivational level per event, their next cut, and how far off they are. The infrastructure for matching a PB against a cut already exists (ADR 023, `motivational_standards` table, `highestStandard()` library, Master board). What's missing is the data, the meet-day age model, the UI surfaces outside the Master board, and the operational screens for coaches to actually run a meet.

We're also fixing two shaped-wrong parts of the data model in the same change: single-day meets and a DQ flag that doesn't exist. Both block the standards logic from being correct.

## Scope (from mocks/README)

Rework `motivational_standards` to USA Swimming's current age groups (10&U, 11-12, 13-14, 15-16, 17-18) and add per-season standard sets. Rename `meets.meet_date` → `start_date` and add `end_date`. Add a "who's swimming" entries table. Add a DQ flag on `meet_swims` that excludes those swims from PBs and cuts. Build a `/coach/times` board, a swimmer Times tab + progress section, a `/coach/standards` admin screen, and a Hy-Tek results import with preview.

Out of scope (even though some appear in mocks): practice goals, skill-change markers on the chart, Seahawks/summer league standards, "Copy last season" and "Import CSV" buttons on the standards page (standards come from the USA Swimming source files), relays.

## PBs today — practice swims

PBs are already computed as `MIN(time_hundredths) WHERE swim_type = 'meet'` in all three code paths that compute them (`parentProgress.ts:281-290`, `coachSwimmers.ts:1116-1128,1727-1737`). ADR 0045 dropped the practice-swim concept — new swims are always `meet`. So the mock's rule "only meet swims count" is already enforced for PBs; the filter stays as a safety net for pre-ADR-0045 rows.

**Recommendation:** keep the `swim_type = 'meet'` filter on every PB and cut query. It's a one-line safety net and makes the intent explicit at every call site. Don't try to drop the `swim_type` column — ADR 0045 kept it on purpose.

## Schema changes

Each migration is generated with `pnpm db:generate`. Custom SQL (CHECK rename, backfill) uses `--custom`.

### 1. `motivational_standards`: USA Swimming age groups + seasons

Current state: table empty, 6-value CHECK constraint on `age_group`, no season column.

New shape:

- **Fork the age-group enum**, don't replace. Add a new `MotivationalAgeGroupSchema` in `packages/shared/src/lib/motivationalAgeGroup.ts` with values `10-under`, `11-12`, `13-14`, `15-16`, `17-18`. Used ONLY by `motivational_standards`, the cut logic in `packages/shared/src/lib/cuts.ts`, and the Master board's standards-matching call site. The existing `AgeGroupSchema` / `ageToGroup`, the ISL + club boards, and golf-score trends stay exactly as they are.
- Drop the existing CHECK `motivational_standards_age_group_check` (migration 0027) and add a new one: `age_group IN ('10-under', '11-12', '13-14', '15-16', '17-18')`.
- Add `standard_set` text (e.g., `usa-swimming`) plus `valid_from_year` and `valid_to_year` integers. USA Swimming publishes standards per **quad**, not per season — the current file covers 2024-2028, so one load covers 4 seasons. New unique constraint: `(standard_set, valid_from_year, valid_to_year, standard_name, event_distance, event_stroke, course, sex, age_group)`. Drop the old 6-column unique. The cut-lookup for a meet in year `Y` filters `valid_from_year <= Y AND valid_to_year >= Y`; if USA Swimming ever amends mid-quad, we insert overlapping rows with `valid_from_year = Y'` and pick the row with the largest `valid_from_year` that still contains `Y`.
- Add `created_at`, `updated_at`, `created_by` (uuid → profiles.id). Needed for the edit-with-audit rule in mock 4.
- Companion table `motivational_standards_audit`: id, standard_id, previous_cut_hundredths, new_cut_hundredths, changed_by, changed_at, reason. One row per edit; original value preserved on the standards row via `created_at` + first audit entry.

Blast radius (with the fork — only files that mention the motivational table or cut matching change):

| Consumer | File | Change |
|---|---|---|
| New Zod enum | `packages/shared/src/lib/motivationalAgeGroup.ts` (new) | Create |
| Barrel export | `packages/shared/src/index.ts` | Add export for `MotivationalAgeGroupSchema`, `meetDayMotivationalAgeGroup` |
| DB CHECK | `apps/api/src/db/schema.ts:1046`, migration `0027_third_killer_shrike.sql` | Drop + re-add in new migration with new values |
| Master-board standards match | `apps/api/src/lib/leaderboard.ts:181-203` (`highestStandard`), `apps/api/src/routes/leaderboard.ts:134-144`, `apps/api/src/routes/coachLeaderboard.ts:209-219,249` | These files pass an age-group string to the standards lookup. Point them at the new `meetDayMotivationalAgeGroup` helper when matching standards — they continue to use `AgeGroupSchema` / `ageToGroup` everywhere else. |
| Fixtures in master-board tests | `apps/api/src/__tests__/leaderboard.lib.test.ts:32,52` | Update the `ageGroup` fixture values on `motivational_standards` rows to the new strings |
| Docs | `docs/data-model.md:1172` | Update to show two age-group enums |
| UI copy | `BoardTable.tsx:32-40` renders tier only — no change | None |

Explicitly **unchanged**: `packages/shared/src/lib/ageGroup.ts`, `packages/shared/src/schemas/leaderboard.ts`, ISL/club leaderboard rendering, `apps/api/src/lib/golfScoreTrends.ts`, `apps/api/src/__tests__/leaderboard.test.ts:155-171` `ageToGroup` tests. They keep the `6-under / 7-8 / 9-10 / 11-12 / 13-14 / 15-18` buckets.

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

All logic lives in `packages/shared/src/lib/cuts.ts` so both coach server, API, and client agree. No DB in these files; they take plain inputs and return plain outputs. Everything is unit-tested with Vitest.

Signatures (all `AgeGroup` references here are the **new** `MotivationalAgeGroup`, not the legacy `AgeGroup` used by leaderboards):

```ts
import type { MotivationalAgeGroup } from "./motivationalAgeGroup"

// Age on a given date, full years.
function ageOnDate(birthDate: string, onDate: string): number

// Meet-day motivational age group (the one that's uniform across the meet).
function meetDayMotivationalAgeGroup(birthDate: string, meetStartDate: string): MotivationalAgeGroup | null

// Highest motivational level a swimmer has reached in one event.
function levelReached(pbHundredths: number, standards: StandardSet): StandardName | null

// Next cut above the swimmer's current level in one event.
function nextCut(pbHundredths: number, standards: StandardSet): { name: StandardName, cutHundredths: number } | null

// Seconds and percent gap to the next cut.
function gapToNextCut(pbHundredths: number, standards: StandardSet): { seconds: number, percent: number } | null

// Per swimmer: 2-3 closest next cuts across all events, ranked by percent.
function focusEvents(bests: PBByEvent, standardsByEvent: StandardLookup, n: 2 | 3 = 3): FocusEvent[]

// Everyone aging up in the next N days. Returns swimmerId + current age group + next age group + birthday date.
function agingUpSoon(swimmers: SwimmerAgeInfo[], today: string, windowDays = 60): AgingUpRow[]
```

Inputs: all times are integer hundredths; dates are ISO `YYYY-MM-DD`; standards are already filtered down to `(standard_set, course)` AND to the row whose `[valid_from_year, valid_to_year]` range contains the meet's year by the caller. The function does equality on `(sex, ageGroup, eventDistance, eventStroke)`.

Rules baked in:
- DQ swims don't appear in `pbHundredths` because the caller excludes them in SQL. The pure function trusts its input.
- Practice swims don't appear either (ADR 0045 + `swim_type = 'meet'` filter).
- Course is a caller choice; the function matches only the standards for the course passed in.
- "Percent gap" = `(pb - cut) / pb * 100`. The mock uses this (e.g., "0.86 s to BB (2.2%)").
- `focusEvents` ranks by smallest percent gap (not seconds — a 2-second gap in a 5-second cut matters more than in a 60-second cut).
- `agingUpSoon` considers only swimmers whose next birthday falls within the window AND whose age group changes on that birthday.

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

Migrations (two or three, so each is reviewable):

1. `motivational_standards` rework: new columns (`standard_set`, `season_start_year`, `created_at`, `updated_at`, `created_by`), replace age-group CHECK, replace unique constraint. Audit table.
2. `meets` rename `meet_date` → `start_date`, add `end_date` + CHECK, backfill.
3. `meet_entries` table.
4. `meet_swims.is_dq` column.

Shared Zod:
- **Do not touch** `AgeGroupSchema` or `ageToGroup()` — they stay on the legacy 6-value enum (fork decision).
- New `MotivationalAgeGroupSchema` (`10-under`, `11-12`, `13-14`, `15-16`, `17-18`) in `packages/shared/src/lib/motivationalAgeGroup.ts`.
- New schemas `MotivationalStandardSchema`, `StandardSetSchema`, `CreateMeetEntryBodySchema`, `MeetEntryResponseSchema`.
- Rename `meetDate` → `startDate` + add `endDate` across every meet schema.

Standards parser + loader (two modes, one script):
- `apps/api/scripts/import-standards.ts`
  - `--parse <file> --set=usa-swimming --valid-from=2024 --valid-to=2028` → parses all three courses out of the one PDF and writes three CSVs: `usa-swimming-2024-2028-scy.csv`, `usa-swimming-2024-2028-scm.csv`, `usa-swimming-2024-2028-lcm.csv`. One command, three outputs, deterministic sort.
  - `--load <file>.csv` → validates with Zod, upserts `motivational_standards`. Idempotent. Prod seeding runs this against committed CSVs, no raw files needed.
- Invoked by `pnpm --filter api standards:parse` and `pnpm --filter api standards:load`.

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
- Run `pnpm db:test:reset && pnpm db:test:migrate` — clean.
- Run `pnpm --filter api standards:parse -- --file data/time-standards/source/usa-swimming-2024-2028-motivational-standards.pdf.pdf --set usa-swimming --valid-from 2024 --valid-to 2028`. Three CSVs appear under `data/time-standards/parsed/`.
- For each CSV, girls row count equals boys row count per age group (sanity invariant).
- Run `pnpm --filter api standards:load` for each of the three CSVs. Count rows.
- Spot-check lookups (these are the acceptance values from the dropped PDF):
  - 10 & under girls, 50 FR, SCY, B = 39.79 (3979 hundredths)
  - 11-12 boys, 100 BK, SCY, AAAA = 59.49 (5949 hundredths)
  - 17-18 girls, 1500 FR, LCM, AAAA = 17:30.69 (105069 hundredths)
- Open an existing meet detail page — dates still render, no 500.
- Create a swim with `isDq: true` and no time — it appears in the list rendering as "DQ" and doesn't change the PB. Create one with `isDq: true` + a time — renders as "DQ · 34.12".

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

Meet create form moves from the inline button in `CoachMeetsContent` to a dedicated page `/coach/meets/new` matching mock 5. Fields: name, first day, last day, course (SCY/SCM/LCM segmented), who's swimming checklist with league label per swimmer.

- Server page `app/coach/meets/new/page.tsx` → `content/CoachNewMeetContent/`.
- Server action: POST `/coach/meets` (date-range body), then POST `/coach/meets/:id/entries` for each checked swimmer in one call.
- "Distances you'll be able to enter" chips are computed client-side from the selected course — static list per course.

Meet detail page `/coach/meets/[id]` becomes the results-by-swimmer view from mock 6. Not grouped by event. Each swimmer card shows every entered event, level chip, PB/cut chips, and 2-3 focus events.

- Edit/delete per swim lives behind a tap on the event row (modal or detail drawer) — no row-level buttons.
- Date in the header renders via `formatDateRange` ("Dec 6 to 7"), never ISO.
- Filter pills: All / New cuts / PBs. Client-only filter.

Enter times screen `/coach/meets/[id]/enter` matches mock 3. One swimmer at a time; "Still to enter" pill strip across the top from `meet_entries` minus swimmers who already have ≥ 1 swim at this meet. Per event: 3-box typed input (existing `TimeInput` component), DQ button, live PB and cut chips computed on the client from the shared cut functions.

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

Update the Times tab on `/coach/swimmers/[id]` so each event shows the best time, current level chip, next-cut gap bar, "aging up" chip when the birthday is within 60 days. The chart lives on `/coach/swimmers/[id]/progress`; use an existing SVG primitive if there is one, otherwise a small component in the Content folder.

- "Next cut" progress bar: fill percent = `(seconds dropped from previous cut) / (gap between cuts) * 100`.
- "Aging up" chip reads from `agingUpSoon` filtered to this swimmer.
- Meet-history table per event already exists in principle (list of swims); extend with a "+PB" or "+Cut" badge per row.

Parent progress page gets the same section but read-only (no "Edit goal" button — practice goals are out of scope).

**Files touched:**
- `content/CoachSwimmerDetailContent/CoachSwimmerDetailContent.tsx` — rewrite `TimesPane` (lines 308-431).
- `content/CoachSwimmerDetailContent/EventCard.tsx` (new sub-component — single-page use, lives in the content folder).
- `content/SwimmerProgressContent/SwimmerProgressContent.tsx` — add chart section for per-event trend.
- `content/ParentSwimmerProgressContent/ParentSwimmerProgressContent.tsx` — same chart section, no edit affordances.
- Tests: new per-component tests for chip rendering, next-cut bar math, aging-up chip.

**API routes:**
- `GET /coach/swimmers/:id/standards-view` — returns { bests, levelReached, nextCut, focusEvents, agingUp } in one shot. Reuse the existing bests query and run cut logic server-side so the client gets a pre-computed payload.
- Parent mirror: `GET /swimmers/:id/standards-view`.

**Click to check:**
- Open Lily M. Times tab — 50 Free card shows "34.12", "BB" chip, "0.83 s to A" progress bar.
- Open her progress page — chart renders with cut lines labeled.
- A swimmer with a birthday 45 days away shows the "aging up" chip; one with a birthday 90 days away does not.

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
- Filters: standard set (USA Swimming only for now — Seahawks/custom are out of scope per README), validity-range dropdown (reads the distinct `(valid_from_year, valid_to_year)` pairs; currently only `2024-2028`), course dropdown, age group dropdown.
- Table: rows = events, columns = cut levels (B, BB, A, AA; "+ Add AAA/AAAA" expands).
- Tap a cell → inline edit (or small modal) → PATCH endpoint writes new value AND writes an `motivational_standards_audit` row in the same transaction.
- No "Import CSV" / "Copy last season" buttons (out of scope per README).
- Page is coach-only (`requireCoach` middleware on every endpoint).

**Files touched:**
- `app/coach/standards/page.tsx`, `content/CoachStandardsContent/` (new).
- `components/CoachNav/CoachNav.tsx` — add "Standards" to the More sheet, below Meets.
- Tests: edit-with-audit integration test (transactional write both rows), coach-only access test, parent attempt returns 403.

**API routes:**
- `GET /coach/standards?set=usa-swimming&validFrom=2024&validTo=2028&course=scy&ageGroup=10-under`.
- `PATCH /coach/standards/:id` — body: `{ cutTimeHundredths: number, reason?: string }`. Writes audit row atomically.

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

- **Two age-group enums.** The fork keeps the legacy enum alive next to the new one. Risk is that someone later wires motivational standards through `ageToGroup` by mistake, or renders "10-under" from a leaderboard row. Mitigation: the two enums live in separate files (`ageGroup.ts` vs `motivationalAgeGroup.ts`) with no cross-import, and the Master-board code calls the new helper explicitly. Call this out in the ADR.
- **ADR 022/032 locked-identity trigger.** Our new `is_dq` column is not identity, so updates are fine. But any future change to `swimmer_id` on a meet swim (e.g., the Hy-Tek "reassign unmatched" flow) must go through the merge handler, not a raw UPDATE. We won't do that in phase 7.
- **Meet-date rename.** The rename `meet_date → start_date` touches 20+ files. We'll script the rename via `pnpm db:generate --custom` + find-and-replace in a single commit per package, but it's a wide diff that needs careful eyes.
- **Standards edit races.** If two coaches edit the same cut at the same time, last-write-wins. Fine for a feature with one coach today; note it in an ADR amendment if we grow coaches.
- **Hy-Tek format variance.** The `.hy3` format has sub-formats and vendor variants. Phase 7 should start with the exact format Jason gets from his meets and expand from there. Ship with 2-3 sample files committed under `data/time-standards/sample-results/`.
- **Audit on standards edits.** The audit table never shrinks. Not a problem at Jason's scale; if we grow, add a retention policy.

## Decisions (resolved)

1. **Age groups: fork, don't replace.** New `MotivationalAgeGroupSchema` (`10-under`, `11-12`, `13-14`, `15-16`, `17-18`) used only by `motivational_standards`, cut logic, and the Master board's standards matching. `AgeGroupSchema` / `ageToGroup`, ISL + club boards, and golf-score trends stay on the existing 6-value enum.
2. **Courses:** the 2024-28 USA Swimming PDF bundles all three (SCY pp 1-4, SCM pp 4-8, LCM pp 8-12). Import all three in one run.

8. **Validity range vs season:** USA Swimming publishes per quad (2024-2028). Model as `valid_from_year` + `valid_to_year` on `motivational_standards`, not `season_start_year`. Lookup filters `valid_from_year <= swimYear AND valid_to_year >= swimYear`; if a mid-quad amendment lands, insert overlapping rows and pick the largest `valid_from_year` that contains the swim year.
3. **Meet date rename:** hard rename `meetDate` → `startDate`; add `endDate`. No alias.
4. **New meet form:** dedicated `/coach/meets/new` page.
5. **`/coach/times` nav placement:** More sheet, above Meets.
6. **DQ:** soft flag `is_dq boolean`, `time_hundredths` nullable only when DQ, CHECK `is_dq OR time_hundredths IS NOT NULL`. Every PB and cut query filters `is_dq = false`.
7. **Hy-Tek sample file:** Hector will drop one before phase 7.
