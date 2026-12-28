# Swimmer page (merged profile + progress)

Plan for `feat/swimmer-page`. Merges `/dashboard/swimmers/[id]` (profile) and
`/dashboard/swimmers/[id]/progress` into a single tabbed page at
`/dashboard/swimmers/[id]`, matching `docs/mocks/swimmer/v4`.

Parent-side only. Coach progress at `/coach/swimmers/[id]/progress` is untouched.

## Goal

A single navy-headed page with tabs Overview, Skills, Starts, Times. Driven
by `?tab=`. Each tab leads with one navy feature block, then quieter cards.
All numbers live in exactly one place. Data-driven hides (no fake blanks).

Reference: `docs/mocks/swimmer/v4/README.md` plus the HTML files for live
motion. `docs/mocks/swimmer/v4/compare/` is ignored (comparison mocks only).

## Routing

- **`/dashboard/swimmers/[id]`**: merged page, server component, reads
  `?tab=` and renders shell + selected panel. Default tab is Overview with
  no query string.
- **`/dashboard/swimmers/[id]/progress`**: becomes a `redirect(…)` to the
  merged page, keyed to `?tab=skills` so existing bookmarks still land on
  the progress-like view. (Alternative: just redirect to the bare URL and
  let it default to Overview. Call this out — my preference is the bare
  URL, so returning users see the new "17 skills moved up" headline.)
  Decision needed.
- **`/dashboard/progress`**: current behaviour keeps working (picker for
  2+ swimmers, redirect to the single swimmer's page for 1). The redirect
  target on line 29 of `app/dashboard/progress/page.tsx` drops `/progress`
  from the tail so it lands on the merged page.
- **`/dashboard/swimmers/[id]/edit`**: still a real page (unchanged routing)
  so deep links keep working. The new Edit button opens the sheet in-page;
  the /edit route is the no-JS fallback.

## Entry points to retarget

Every link we change points to the bare swimmer URL (no `/progress`):

| File | Line | Change |
| --- | --- | --- |
| `content/ParentDashboardContent/SwimmerCard.tsx` | 189 | drop `/progress` from "View progress" |
| `content/ParentDashboardContent/SwimmerCard.tsx` | 196 | keep; already bare URL |
| `content/ParentProgressContent/ParentProgressContent.tsx` | 164 | drop `/progress` from picker card |
| `app/dashboard/progress/page.tsx` | 29 | redirect lands on bare URL |
| `components/ParentNav/ParentNav.tsx` | 28 | active-match logic unchanged (still `startsWith("/dashboard/swimmers")`) |

"View profile" collapses into "View progress" on the dashboard card — the two
buttons used to point at two pages; now they'd point at the same URL. Call
this out: the dashboard swimmer card goes from a two-button footer to one
pill. That's one less action to design around; verify with the user before
committing.

## Data audit (every field the mocks use)

Confirmed from the current parent API:

| Mock field | Source | Notes |
| --- | --- | --- |
| Avatar initial, name, age | `ParentSwimmer` + `parentSwimmerAge` helper | existing |
| Club name | `ParentSwimmer.clubs` joined with `/parent/clubs` | existing `swimmerClubName` helper |
| Last lesson date | `fetchPastLessons` filtered by swimmer | existing |
| "See lessons" link | `/dashboard/lessons?swimmer=<id>` | existing |
| Switcher swimmer list | `fetchSwimmers` | existing |
| "17 skills moved up since November" | compute from `ParentScoreHistoryResponse.recentChanges` where `direction === "up"` within the current season/window (defaults to Sept 1 of current school year) | derived client-side, pure |
| "12 evaluations · last graded Dec 17" | `scoreHistory.points.length` + newest `sessionDate` | derived |
| Level distribution bar (55 / 29 / 12) | newest `scoreHistory.points[-1].counts` collapsed to Emerging (1-2) / Developing (3) / Competent (4-5) — pick a collapse that matches the mock legend | derived; confirm collapse rule |
| "Where her 96 rated skills are now" | newest point's totals (level1+2+3+4+5) | derived |
| Recent wins list | `scoreHistory.recentChanges` filtered to direction "up", 3 newest | derived |
| Coach note pull quote + name + date | `progress.latestCoachingPriority` (`text`, `coachFirstName`, `sessionDate`) | existing |
| Working on next cards | `progress.coachingPriorities[].targetSlug/targetName/chain` + the target skill's `current` + `levelDescriptors` for "To reach <level>: <text>" | existing; same source the current CoachFocusList uses |
| Snapshot radar (9 groups) | `scoreHistory.points[-1].screenGroupRollups` | existing |
| Strongest / most-room group | group rollups sorted by average | derived |
| "Where Lily stands" rated / strongest / most room | counts + group rollups | derived |
| Group progress bars (avg, rated/total) | group rollups | derived |
| All skills grouped by category with Up-N delta pills | `progress.skills[]` grouped by `categoryId`/`categoryName`; delta = `current.grade - history[0].grade` with sides collapsed to the weaker side (reuse the logic in `lib/screenGroups.ts`) | existing |
| Starts tab pill filter | `progress.startProgress[].slug/name/grade.status` ("Not started" when `status === "in_progress"`) | existing |
| Dive arc with per-part grade | `progress.startProgress[selected].components[].name/current.grade` | existing |
| Reaction time stat + delta | component's `history` (measurement values) first vs latest | existing; need the measurement field — components carry `current`, not history. **Gap** below. |
| Entry distance stat + delta | component's measurement history | same gap |
| Session-by-session grid | each component's grade `history` across the 5 newest common session dates | **gap** — see below |
| Reaction trend chart | component's measurement history | same gap |
| "Next for this start" tip | start's `coachingPriorities[0]` or the first component's `levelDescriptors` | existing (via ProgressCoachingPriority) |
| Times tab event pills | `timesView.courses[default].events[]` labels | existing |
| Personal best time + meet + date | `TimesViewEventCard.bestTimeString`, `bestMeetName`, `bestSwumOn` | existing |
| "Faster since <first-swim-date>" | `history[0]` vs `history[last]` of selected event (history is already sorted newest first — iterate) | derived |
| "To <cut>" progress bar | `timesView.courses[].focusEvents[]` → `label`, `secondsAway`, `percentAway` | existing |
| Chart grid + swims | event `history[]` with `timeString`, `swumOn`, `isPb`, `newCutLabel` | existing |
| Cuts card | event's `chartCutLines[]` + `focusEvents` | existing |
| Meet history (paginated 5) | event `history[]` paginated client-side | existing |
| Golf score summary ("28.0 · steady since Dec") | `fetchParentGolfScore().trends` best per category | existing |

### Gaps (hidden, never faked)

1. **Component measurement history (reaction time, entry distance)**
   `StartComponentProgressSchema` only carries `current`, not a history array.
   The parent progress response doesn't expose per-component history. For
   this PR: show the component's `current` value as "0.8 s" (or whatever the
   measurement is), and **hide** both the "faster than her first" delta and
   the reaction trend chart until the API grows per-component history. The
   session grid is a separate gap, below.

2. **Session-by-session start grid**
   Needs per-component grade history across session dates. Each start
   component IS a skill (lives in `progress.skills` with its own `history`
   array keyed by `sessionId/sessionDate`). The grid can be built by
   intersecting the selected start's component slugs against
   `progress.skills[slug].history`, bucketing by the 5 newest shared session
   dates. That works with what we have — not a gap, just a call-out that
   the data flow is "components → match skills by slug → walk history".

3. **"Age today label" / age-group filter for cuts**
   `TimesViewResponse.swimmer.ageTodayLabel` is already there. Cuts card
   just reads it; if null, hide the "10 & under" badge text.

4. **"Last lesson" next to the header title**
   Needs a lesson for this swimmer with `startsAt` in the past. Reuse
   `fetchPastLessons` and `filterLessonsForSwimmer`. When there are no past
   lessons, drop that line entirely (don't say "No lessons yet" — the mock
   never shows a blank).

5. **"17 skills moved up since November" window**
   `recentChanges` is capped at 20 most recent. If a swimmer's season has
   more than 20 up-direction events, the headline underestimates.
   Acceptable for now — call out as a future server-side rollup. Hidden
   entirely when `recentChanges.filter(up).length === 0`.

Everything else in the mocks maps cleanly.

## File structure

```
apps/web/src/
  app/dashboard/swimmers/[id]/
    page.tsx                      ← server component, fetches everything,
                                     reads searchParams.tab, renders shell
    loading.tsx                   ← skeleton for lead block + 2 cards
    progress/page.tsx             ← redirect(`/dashboard/swimmers/${id}`)
  content/SwimmerPageContent/
    index.ts
    SwimmerPageContent.tsx        ← "use client" orchestrator; owns tab
                                     state via URL (useSearchParams)
    SwimmerHeader.tsx             ← navy header, back link, avatar, name
                                     + switcher, Edit button; client
    SwimmerSwitcher.tsx           ← listbox + button; client
    TabList.tsx                   ← role=tablist, arrow-key handling, Links
    EditSheet.tsx                 ← client dialog, wraps the form
    panels/
      OverviewPanel.tsx           ← lead block + coach note + working on
                                     next + snapshot
      SkillsPanel.tsx             ← lead block + group pills + category
                                     collapsibles
      StartsPanel.tsx             ← start pill filter + lead block + grid
                                     + trend + next
      TimesPanel.tsx              ← event pills + lead block + cuts +
                                     meet history pager + golf summary
    empty/
      OverviewEmpty.tsx           ← "first evaluation on its way"
      SkillsEmpty.tsx             ← 1-5 scale + "0 of N rated"
      StartsEmpty.tsx             ← list of start types as "Not started"
      TimesEmpty.tsx              ← "when times appear" + golf if present
    helpers.ts                    ← pure derivations (skillsMovedUp,
                                     distributionBuckets, strongestGroup,
                                     firstAndLatest, focusEventText, etc.)
    SwimmerPageContent.module.css ← grid templates, skeleton shapes,
                                     count-up @property --num
  content/SwimmerProfileContent/  ← delete after merge
  content/ParentSwimmerProgressContent/ ← delete after merge
```

Shared chart / section components we already have and plan to reuse:

- `components/StartsSection` (dive arc) — reuse, trim to parent-only use
- `content/SwimmerProgressContent/charts/TimesProgressChart` — reuse for
  the times chart with a "From 0" toggle and keyboard-focusable points
- `content/SwimmerProgressContent/charts/CategoryRadar` — reuse for Overview
  Snapshot
- `lib/screenGroups.ts` — reuse for skill grouping and Up-N deltas
- `lib/progressCharts.ts` — reuse `firstScreenGroupSnapshot`,
  `latestScreenGroupSnapshot`, etc.

Deletions after merge: `SwimmerProfileContent/*` and
`ParentSwimmerProgressContent/*` are removed in the final commit after the
new page is behind. Their tests are rewritten against the new content,
not ported wholesale.

## Tokens

Current `tokens.css` already carries everything the mocks name except the
grade colors. We add these (in both themes):

```css
--color-grade-1: #C9D3F5; --color-grade-1-fg: #0B1022;
--color-grade-2: #9DB0F7; --color-grade-2-fg: #0B1022;
--color-grade-3: #6F8BFA; --color-grade-3-fg: #0B1022;
--color-grade-4: #3D63F5; --color-grade-4-fg: #FFFFFF;
--color-grade-5: #1440F0; --color-grade-5-fg: #FFFFFF;
```

Dark values (from the README contrast table):

```css
--color-grade-1: #2F4478; --color-grade-1-fg: #E8EBF1;
--color-grade-2: #3E5AA8; --color-grade-2-fg: #FFFFFF;
--color-grade-3: #5B7CFF; --color-grade-3-fg: #0B1022;
--color-grade-4: #7390FF; --color-grade-4-fg: #0B1022;
--color-grade-5: #A9BBFF; --color-grade-5-fg: #0B1022;
```

`--color-divider-section` already exists. `--color-card-on-section` (the
`#1D2440` / `#1F3160` inner-card tone on navy blocks) also already exists
as `--color-card`. We don't need a parallel token — just use `--color-card`
inside navy sections (matches the semantic the existing dashboard uses).

No other new tokens. All other mock colours map 1:1 to existing tokens:

| Mock | Token |
| --- | --- |
| `--bg` | `--color-background` |
| `--section` | `--color-section` |
| `--card` | `--color-surface-raised` |
| `--border` | `--color-border` |
| `--muted` | `--color-text-secondary` |
| `--accent` | `--color-accent` |
| `--secCard` | `--color-card` |
| `--secDiv` | `--color-divider-section` |
| `--accSec` | `--color-accent-on-section` |
| `--onsec2` | `--color-text-secondary-on-section` |
| `--okSec` | `--color-success` |
| `--secbtn` | `--color-icon-button-background` (confirm; dark navy variant) |
| `--t2bg` / `--t2fg` | avatar palette (existing `paletteFor`) |

## Motion

Table from the README, mapped to implementation. All curves pulled from
existing `--ease-out` / `--ease-in-out` on `:root` if present; if not, add
them in `tokens.css` so the whole app benefits (ADR 012 already sets a
design-token-system precedent).

| Element | Tool | Properties | Curve | Duration | Delay |
| --- | --- | --- | --- | --- | --- |
| Lead block + section cards on tab enter | CSS animation on `.rise` (keyframes) | `opacity`, `translateY(8px)` | `--ease-out` | 280ms | 0 / 60 / 120 / 180 / 240 stagger |
| "17" numeral count-up | CSS `@property --num` counter | `content: counter(n)` | `--ease-out` | 900ms | 120ms |
| Distribution bar, group bars, cut progress | CSS animation on `.grow` | `transform: scaleX(0→1)` with `transform-origin: left center` | `--ease-out` | 600ms | 200ms base, 40ms per-bar stagger |
| Times chart line | CSS animation on `.draw` | `stroke-dashoffset: 1→0` | `--ease-in-out` | 900ms | 200ms |
| Chart points, grid cells | CSS animation on `.pop` | `scale(0.4→1)` + `opacity` | `--ease-out` | 240ms | 70ms / 50ms stagger |
| Cut line, end labels, area fill | CSS animation on `.fade` | `opacity` | `ease-out` | 400ms | 700ms |
| Tab change | CSS transition on tab link | `background-color`, `color` | `--ease-out` | 200ms | 0 |
| Buttons, chips, cards that link | CSS transition on `.press:active` | `transform: scale(0.97)` | `--ease-out` | 160ms | 0 |

Rules we enforce in the implementation (from the animate skill):

- `transform` and `opacity` only. No `width`/`height` animations except
  known-safe cases.
- Never `scale(0)`; the count-up and bars start at a visible baseline.
- Reduced motion: wrap every `.rise/.count/.grow/.draw/.pop/.fade` rule in
  `@media (prefers-reduced-motion: reduce) { animation: none; }` and set
  `.draw { stroke-dashoffset: 0 }`, `.count::after { content: counter(n, var(--to)); }`.
- Hover gated: `@media (hover: hover) and (pointer: fine)` on anything
  with a hover transform.
- Entrance animations run on panel mount only (the tab orchestrator mounts
  a single panel at a time), never on scroll or re-render. Keyboard tab
  changes still trigger them — we're not treating tab switch as a
  "keyboard action"; it's a navigation, not a keyboard shortcut.

Only new tokens for motion if `--ease-out` / `--ease-in-out` don't
already exist on `:root` — I'll check during implementation and add them to
`tokens.css` if missing (one commit, called out).

## Accessibility

- Skip link to `#panel-<tab>` as the first body element.
- Single `h1` (swimmer name). Section headings `h2`/`h3` in order.
- Tab list: `role="tablist"`, `role="tab"` on each link with `aria-selected`,
  `aria-controls`, `tabindex` roving. Arrow left/right moves, Home/End
  jumps, Enter/Space activates (though each tab is also a plain
  `<Link href="?tab=…">` so keyboard navigation works without JS).
- `role="tabpanel"` with `aria-labelledby` and `tabindex="0"`; focus the
  panel on tab change so screen readers announce it.
- Swimmer switcher: `button` with `aria-haspopup="listbox"` +
  `aria-expanded`, `role="listbox"` dropdown with `role="option"` +
  `aria-selected`. Escape closes. Focus returns to the button. Only shown
  when `swimmers.length >= 2`.
- Times chart: `role="group"` with a summary `aria-label`. Each point is
  `tabindex="0"` with a per-point `aria-label` ("ISL Meet, Dec 18: 27.01
  seconds, personal best"). Focus shows a visible ring (3px
  `--color-focus-ring`, 2px offset) and a tooltip. "Show as table" button
  swaps to a real `<table>` with a `<caption>`.
- Cells in the start grid show the number itself; `.sr`-hidden text
  carries the level name ("1 Emerging"). The grid is a real `<table>` with
  row + column headers.
- Count-up numeral is `aria-hidden`; the final value lives in `.sr` text.
- Bars that are visual only are `aria-hidden`; a value sits next to them.
- Progress-to-cut bar uses `role="progressbar"` with
  `aria-valuenow`/`min`/`max` + `aria-labelledby`.
- 44px minimum for every interactive element (already a design-system rule).
- Focus ring: 3px outline with 2px offset, on every focusable element,
  using `:focus-visible { outline: 3px solid var(--color-focus-ring); outline-offset: 2px; }` in `globals.css`.

## Empty states

Per the README spec. All data-driven, per tab:

- **Overview, new swimmer** (no evaluations yet): first-evaluation card
  with 3 steps and a "Book her first lesson" CTA.
- **Skills, none rated**: 1-to-5 scale explainer + group grid with
  "0 of N rated" per group.
- **Starts, none graded**: list each start type as "Not started" with
  the short explainer.
- **Times, no meets**: "when times appear" explainer. Golf-score card
  renders only if golf data exists.
- **Loading**: `loading.tsx` renders the lead-block + two-card skeleton
  for whatever tab the URL asks for (default Overview).

Per-field hides inside a populated tab (README's "hide, don't show blanks"):

- Coach note hidden entirely when `latestCoachingPriority === null`.
- "To reach …" tips and "Next for this start" hidden when no text.
- Session-by-session grid needs 2+ graded starts, else one-line callout.
- Cuts card hidden when no standards apply (no `focusEvents` + no
  `chartCutLines` for the swimmer's age group + course).
- Meet history pager hidden when ≤ 5 swims.
- Times chart hidden when < 2 swims; PB block still shows.

## Edit sheet

The new Edit button opens a right-side sheet on tablet+ / full-screen on
phone. It wraps the existing swimmer-edit form and the Privacy toggle
(`PublicToggleSection`), both lifted out of `/edit/page.tsx` + the current
profile. Implementation plan:

1. Extract the form body of `EditSwimmerContent` into a shared presentational
   component (keeps field layout + submit action identical).
2. Build `EditSheet.tsx` — a client `<dialog>` with the shared form + the
   `PublicToggleSection` under a "Privacy" heading. Controls open state via
   a `?edit=1` query param so back-button closes the sheet.
3. `/dashboard/swimmers/[id]/edit/page.tsx` becomes a `redirect` to
   `?edit=1` on the merged page. Deep links still work, server actions
   still live where they do.

Risk call-out: the edit form is a non-trivial component. Doing the sheet in
this PR means shipping two scope items at once (merged view + edit UX).
Alternative: keep the Edit button navigating to `/edit` for this PR and
tackle the sheet in a follow-up. Mock faithfulness suffers slightly but
the diff stays scoped. **I'll default to the follow-up split and build the
Edit button as a navigate, unless you say otherwise.**

## Testing

Per-package test counts for this plan: shared 0 / api 0 / web +~12
/ integration 0.

- `__tests__/swimmerPage.test.tsx` — covers the server page's role gate,
  404 / 403 behaviour on swimmer fetch, redirect cases.
- `__tests__/swimmerPageContent.test.tsx` — renders each tab via
  `?tab=…`, asserts lead-block text, hides sections when data is missing,
  shows the right empty state per tab.
- `__tests__/swimmerPageHelpers.test.ts` — pure derivations
  (`skillsMovedUpSince`, `distributionBuckets`, strongest/weakest group,
  per-start session-grid intersection, "faster since first" computation
  for both times and reaction).
- `__tests__/swimmerSwitcher.test.tsx` — listbox keyboard behaviour,
  escape to close, hidden when `swimmers.length < 2`.
- `__tests__/swimmerTabs.test.tsx` — arrow-key roving tabindex, Home/End,
  URL update on click, back-forward restoration.
- `__tests__/parentProgressRedirect.test.ts` — asserts the old
  `/swimmers/[id]/progress` redirect lands on the bare URL and that
  `/dashboard/progress` picker redirects correctly.
- `__tests__/swimmerCard.test.tsx` — updates existing expectations so both
  pills (if we keep two) or the single CTA (if we collapse) point at
  the bare URL.

Snapshot/visual review is manual against the v4 PNGs (desktop, tablet,
phone, dark). No Playwright/visual test added — not in current repo setup.

Integration tests are out of scope: no backend changes.

## Commit order

Each commit stays reviewable. UI commits aren't pushed until the user
has checked them.

1. `feat(web): add v4 grade tokens` — tokens.css only. Tests: none; typecheck.
2. `feat(web): extract pure derivations for swimmer page` — helpers.ts +
   its unit tests. No UI change.
3. `feat(web): add SwimmerPageContent shell + Overview panel` — server
   page, loading.tsx, orchestrator, tab list, SwimmerHeader, OverviewPanel,
   OverviewEmpty. Old `/edit` page still linked.
4. `feat(web): add Skills panel` — SkillsPanel, SkillsEmpty.
5. `feat(web): add Starts panel` — StartsPanel, StartsEmpty, reuses
   StartsSection.
6. `feat(web): add Times panel` — TimesPanel, TimesEmpty, chart "From 0"
   toggle, meet history pager, show-as-table.
7. `feat(web): redirect old progress + profile paths; retarget entry
   points` — /swimmers/[id]/progress → bare URL, /dashboard/progress picker
   updated, dashboard SwimmerCard updated.
8. `refactor(web): delete SwimmerProfileContent + ParentSwimmerProgressContent`
   — removes the old content folders and their tests. Lands last so a
   bisect still boots the old page through commit 7.
9. (Optional follow-up PR) Edit sheet.

After each commit: `pnpm typecheck && pnpm lint && pnpm --filter web test`.
Full `/check` runs once before opening the PR.

## Decisions

1. `/swimmers/[id]/progress` → redirect to the bare URL. Overview is the
   landing tab.
2. Dashboard SwimmerCard: collapse the footer to a single pill labelled
   "View progress", pointing at the bare URL. "View profile" button goes
   away.
3. Edit sheet is a follow-up PR. In this PR the Edit button navigates to
   `/dashboard/swimmers/[id]/edit`. The Privacy / leaderboard switch moves
   off the merged page. It already lives on `/edit` (via
   `PublicToggleSection` in `EditSwimmerContent.tsx`), so no migration is
   needed — I'll just verify it's still reachable from /edit before
   deleting the standalone section from the profile.
4. "Moved up since" window: `startDate = max(Sep 1 of current school year,
   first session date for this swimmer)`. Label is formatted from that
   date ("since September", "since November"). The **count** is
   server-computed via a new `seasonSummary` block on the score-history
   response — `recentChanges` stays capped at 20 for the Recent wins list
   but the headline number is independent of that cap.

## Commit order (updated)

1. `feat(web): add v4 grade tokens` — `tokens.css` only.
2. `feat(shared,api): add seasonSummary to score-history` — shared schema
   + coach + parent handlers + API vitest coverage.
3. `feat(web): extract pure derivations for swimmer page` — helpers + unit
   tests. No UI change.
4. `feat(web): add SwimmerPageContent shell + Overview panel` — server
   page, `loading.tsx`, orchestrator, tab list, header, Overview + empty.
5. `feat(web): add Skills panel`.
6. `feat(web): add Starts panel`.
7. `feat(web): add Times panel`.
8. `feat(web): redirect old paths + retarget entry points` — /progress
   redirect to bare URL, picker redirect updated, SwimmerCard collapsed
   to one CTA.
9. `refactor(web): delete SwimmerProfileContent + ParentSwimmerProgressContent`.
