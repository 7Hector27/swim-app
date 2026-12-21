# UI polish: Meets with Times, Cuts and Leaderboards tabs

Branch: `fix/ui-polish`. Mock: `docs/mocks/meets/meets-tabs.html` (colors and sample copy only; build with our tokens).

Merges three coach pages into one tabbed page at `/coach/meets`:

- `/coach/times` (Times & cuts board)
- `/coach/standards` (Time standards admin)
- `/leaderboard` landing (board tiles only; the public `/leaderboard/*` boards stay as-is)

Follows the pattern established by `2cd8134 feat(coach): merge /coach/pools into /coach/availability as tabs`.

## Non-goals

- No API schema or endpoint changes. `/coach/times-board`, `/coach/standards*`, `/leaderboard/summary` all stay.
- No change to `/leaderboard/*` (parent-facing) or `/coach/meets/[id]` and `/coach/meets/new`.
- No parent nav changes.

## Tabs shape

Four tabs, left to right: **Meets · Times · Cuts · Leaderboards**.

- URL: `/coach/meets` (default = Meets). Other tabs use `?tab=times`, `?tab=cuts`, `?tab=leaderboards`.
- Unknown `?tab=` values fall back to Meets.
- Active tab's URL replaces (not push), scroll:false — same as Availability.

## Step 1 — Extract shared Tabs shell

Pull the tab UI out of `CoachAvailabilityContent` into a reusable client component.

**New file:** `apps/web/src/components/Tabs/Tabs.tsx`

Public API (sketch):

```ts
export interface TabDef<Key extends string> {
  key: Key;
  label: string;
}

export interface TabsProps<Key extends string> {
  tabs: readonly TabDef<Key>[];
  active: Key;                 // parent decides via URL; shell does not parse
  defaultKey: Key;             // used when switching to default to clean the URL
  ariaLabel: string;
  paramName?: string;          // default "tab"
  children: (tab: Key) => ReactNode;  // called once per render; shell owns panel wrapping
  // Lazy-mount: once a tab is rendered it stays mounted. Shell tracks which
  // panels have been mounted and renders `children(key)` only for mounted keys.
}
```

Behavior (lifted verbatim from Availability):

- `role="tablist"` + `aria-label`, `role="tab"` buttons with roving `tabindex`, `aria-selected`, `aria-controls`, matching `role="tabpanel"` + `aria-labelledby`.
- Keyboard: ArrowLeft/Right wrap, Home/End jump, focus follows selection via `requestAnimationFrame`.
- `router.replace(target, { scroll: false })`, drops `?tab=` when switching to `defaultKey`.
- Phone: `flex-1 tablet:flex-none` tabs + `overflow-x-auto` on the tablist so long labels scroll sideways on narrow screens (the CSS mock shows the same behavior at ≤560px).
- Hidden panels use the `hidden` attribute, not unmounting (preserves panel state once mounted).

**Update:** `apps/web/src/content/CoachAvailabilityContent/CoachAvailabilityContent.tsx` consumes the shared Tabs. Tab-shell state (`?tab=` parsing, roving focus, keyboard, replace calls) moves into `Tabs`; Availability keeps its data props and chooses the default. `__tests__/tabRouting.test.tsx` moves alongside the shared component as `components/Tabs/__tests__/tabs.test.tsx` and drops Availability-specific mocks (stubs the parent-provided panel content instead). A thin Availability-specific test covers "arriving at `?tab=pools` lazy-mounts PoolsTab" to preserve Availability's data-fetching guarantee.

## Step 2 — Server page restructure

**File:** `apps/web/src/app/coach/meets/page.tsx`

- Accept `searchParams` with `tab` plus the existing per-tab params (`league`, `set`, `setId`, `course`, `ageGroupId`, `sex`).
- Parse `tab` → `"meets" | "times" | "cuts" | "leaderboards"` with Meets fallback.
- **Fetch strategy:** fetch all four datasets in parallel on every visit (matches Availability's "all-up-front" pattern; each payload is already small). Pass them all to `CoachMeetsContent` which decides what to render per active tab + lazy-mount.
  - `fetchMeets(accessToken)` — Meets list. **If this fails, throw to the error boundary** (as today's page does). Meets is the landing tab; without it the page has no reason to render.
  - `fetchCoachTimesBoard(accessToken, { league, set })` — Times board. Already returns `FetchCoachTimesBoardResult` with an `ok: false` branch; forward it as-is. **Does not throw.**
  - `fetchCoachStandardsSets(accessToken)` + conditional `fetchCoachStandardsGrid(...)` — Cuts (same resolution logic `/coach/standards/page.tsx` has today; lifted verbatim into a helper). Already returns `FetchCoachStandards*Result` soft-failure envelopes. **Does not throw.**
  - `fetchLeaderboardSummary()` — Leaderboards qualifying array. Today's return is `summary ?? null`; the panel treats `null` as "couldn't load" and shows the inline error. **Does not throw.**
- Metadata stays `title: "Meets · Axiom Aquatics"`.
- **Per-tab error fallback:** each non-meets panel owns an inline error state ("Couldn't load this. Refresh to try again.") used when its soft-failure envelope is `ok: false` (or `null` for leaderboards). The other tabs keep working.

If this proves wasteful once we see production numbers, we can gate fetches on `activeTab` later. For now, matches Availability precedent.

## Step 2a — URL params shared across tabs

Times (`league`, `set`) and Cuts (`setId`, `course`, `ageGroupId`, `sex`) filters all live in the same query string as `?tab=`. Behaviour:

- Switching tabs preserves every filter param. Only `tab` gets written/dropped. (Tabs component already does this by starting from `searchParams.toString()` and only touching its own key.)
- Changing a Times or Cuts filter keeps the current `tab` value in the URL — the panels build their URLs the same way, starting from the current searchParams.
- Verified by a dedicated test in `tabRouting.test.tsx`:
  - Start at `?tab=times&league=club`; click Cuts → URL is `?tab=cuts&league=club`.
  - Start at `?tab=cuts&setId=abc`; click Times → URL is `?tab=times&setId=abc`.
  - Start at `?tab=times&league=club`; pretend-change a filter to `league=all` → URL stays on `?tab=times`.

## Step 3 — CoachMeetsContent becomes the shell

**File:** `apps/web/src/content/CoachMeetsContent/CoachMeetsContent.tsx`

New responsibilities:

- Page header: `<h1>Meets</h1>` plus sub: "Meets, times, cuts and leaderboards."
- Renders `<Tabs tabs={...} active={...} defaultKey="meets" ariaLabel="Meets sections">` with four panels.
- Parses `?tab=` with a `readTab()` helper (same shape as Availability's `readTab`).

The existing CoachMeetsContent body (header + Create meet button + meets list) is extracted into `MeetsPanel.tsx` under the same folder. The outer "Meets" heading moves up into the shell; the panel is just the Create button + list.

## Step 4 — Tab panels (file moves)

All panels live under `apps/web/src/content/CoachMeetsContent/`:

- **`MeetsPanel.tsx`** — Create meet button + meets list (today's CoachMeetsContent body, minus the h1).
- **`TimesPanel.tsx`** — body of today's `CoachTimesBoardContent`, with these deletions:
  - Dashboard backlink (lines 109–114) — the tab shell is the nav now.
  - Outer `<h1>Times & cuts</h1>` block — the shell owns the page title.
  - **The "Recent meets" section (lines 284–309)**, including its "+ New meet" link. The imports `TimesBoardRecentMeet` and the `MeetRow` component inside TimesPanel are dropped. (API still returns `recentMeets`; the panel just ignores it.)
  - "Edit time standards ›" link (line 175) → `<Link href="/coach/meets?tab=cuts">`. Still works as a server-rendered link; the shell will initialize on the Cuts tab.
- **`CutsPanel.tsx`** — body of today's `CoachStandardsContent`, with these deletions:
  - `Header` component's `<Link href="/coach/times">` backlink (lines 227–232) — the tabs replace it.
  - Outer `<h1>Time standards</h1>` block — the shell owns the page title.
  - The "Valid Sep 1 … to Aug 31 …" line stays, moves into a small helper above the set pills (the mock places this in the top-right of the filter bar; close enough to current UX).
- **`LeaderboardsPanel.tsx`** — board tiles from today's `LeaderboardLandingContent`, with:
  - No `<h1>Leaderboards</h1>` — the shell owns the title. Short lead-in sub copy ("Personal bests across every swimmer whose family opted in. Parents see these boards too.") from the mock.
  - Empty state when `qualifying.length === 0`: short line "Not enough results yet. Check back after the next meet." (same copy as today's landing). **The tab stays visible**; it just shows the empty state.

Delete the folders once nothing references them:

- `apps/web/src/content/CoachTimesBoardContent/`
- `apps/web/src/content/CoachStandardsContent/`

`LeaderboardLandingContent/` stays — it's still rendered at `/leaderboard` for parents. Factor `BOARD_CARDS` into a shared module (`apps/web/src/content/LeaderboardLandingContent/boardCards.ts`) and import from both `LeaderboardLandingContent` and the new `LeaderboardsPanel` so the three tile descriptions don't drift.

## Step 5 — Redirects

Same pattern as `/coach/pools/page.tsx`:

- `apps/web/src/app/coach/times/page.tsx` → `redirect("/coach/meets?tab=times")`. Drops filter params to keep it simple; deep-links from external places are unlikely.
- `apps/web/src/app/coach/standards/page.tsx` → `redirect("/coach/meets?tab=cuts")`. Same.

Leave `/leaderboard` and `/leaderboard/*` alone.

## Step 6 — CoachNav cleanup

**File:** `apps/web/src/components/CoachNav/CoachNav.tsx`

`MORE_SHEET_BASE` (lines 26–34): remove "Times & cuts" (line 27), "Standards" (line 29), and "Leaderboards" (line 30). Keep "Meets", "Families", "Availability", "Account settings". Order after removal: Meets, Families, Availability, Account settings.

`DESKTOP_NAV_BASE` (lines 36–45): remove "Times & cuts" (line 41) and "Leaderboards" (line 43). Keep "Meets". Final desktop order: Home, Schedule, Availability, Swimmers, Meets, Families.

Unused icon components (`TimesCutsIcon`, `StandardsIcon`) and `SHEET_ICONS` entries get removed. `MeetsIcon` stays. Confirm the `hasAnyBoard` filter block (lines 49–52) can go too — no more Leaderboards entry to hide.

## Step 7 — Link and deep-link updates

- `CoachTimesBoardContent.tsx` line 175 → updated inside new `TimesPanel`: `href="/coach/meets?tab=cuts"`.
- `CoachStandardsContent.tsx` line 228 → removed inside new `CutsPanel`.
- `CoachSwimmerDetailContent.tsx` line 354 (`/coach/swimmers/${row.swimmerId}?tab=times`): **no change**. That's a swimmer-detail tab, not the board.
- `CoachSwimmerDetailContent.tsx` line 89 comment ("Deep link: ?tab=times from the /coach/times board…") updated to say `/coach/meets?tab=times` for accuracy.
- Email templates: none reference these paths (confirmed by grep across `apps/api` + email templates).
- Notifications: none reference these paths (confirmed).

## Step 8 — Tests

- `apps/web/src/__tests__/coachTimesBoardQualifyingCopy.test.tsx`: update import to `TimesPanel`, change `usePathname` mock to `/coach/meets`, drop any assertions that depend on the removed outer h1 / backlink / recent meets section. Qualifying vs levels copy on the summary tile + "Closest to …" heading is the behavior under test — those stay.
- `apps/web/src/__tests__/meetsUI.test.tsx`: imports `CoachMeetsContent`. Since the Meets tab body is in `MeetsPanel`, either render `MeetsPanel` directly or wrap `CoachMeetsContent` with the tabs + `?tab=` (no param → Meets is active by default). Keep the delete-action coverage.
- `apps/web/src/__tests__/coachSwimmerDetail.test.tsx` line 256 comment text update ("from `/coach/meets?tab=times`").
- **New:** `apps/web/src/content/CoachMeetsContent/__tests__/tabRouting.test.tsx` — mirrors Availability's tab test but with four tabs. Covers:
  - default to Meets, aria selection, `?tab=times|cuts|leaderboards` select the right tab, unknown value falls back to Meets.
  - Keyboard: Arrow wrap, Home/End.
  - Lazy-mount: inactive panels are not in the DOM until first activated; once activated they stay.
  - Clicking Meets drops the `tab` param; clicking anything else sets it.
- If the shared `Tabs` component gets a direct test, Availability's `tabRouting.test.tsx` thins out to a single lazy-mount assertion specific to Pools.
- `/check` once at the end before opening a PR.

## Verification steps (manual)

- `pnpm dev`, log in as coach.
- Visit `/coach/meets` — lands on Meets tab, meet list renders, "+ Create meet" works.
- Click Times — URL becomes `/coach/meets?tab=times`, closest-to-cut list and summary tiles render, "Recent meets" section is gone, "Edit time standards ›" link jumps to Cuts.
- Click Cuts — URL becomes `/coach/meets?tab=cuts`, set pills + filter bar + grid all work; editing a cut still saves.
- Click Leaderboards — URL becomes `/coach/meets?tab=leaderboards`, board tiles show; "View board →" links go to `/leaderboard/club` etc. Confirm empty state when no boards qualify (toggle in staging or mock).
- Hit `/coach/times` and `/coach/standards` directly → redirect to the right tab.
- Nav: Times & cuts, Standards, Leaderboards are gone from More sheet and desktop nav; Meets remains.
- Parent account unaffected: `/leaderboard` still renders landing; `/leaderboard/*` boards still work.
- Phone width: tab row scrolls sideways; tap targets stay ≥44px.
- Keyboard-only: Tab into tablist, arrow keys cycle, Enter/Space activates, roving tabindex behaves.
- No `/coach/times` or `/coach/standards` URLs linger in the UI or emails.

## Progress log

Update this section as work lands. Keep it skim-length.

- [x] 1. Shared `Tabs` component + Availability migrated — `components/Tabs/Tabs.tsx` + index + generic test (12 cases). `CoachAvailabilityContent` now consumes it; its tab-routing test trimmed to the Availability-specific lazy-mount of Pools. All 1950 web tests pass.
- [x] 2. `/coach/meets/page.tsx` fetches all four datasets in parallel. Meets throws to the error boundary; times/sets/summary are soft so their panels render inline "Couldn't load" without taking the page down.
- [x] 3. `CoachMeetsContent` becomes the tab shell (`h1` "Meets" + sub "Meets, times, cuts and leaderboards." + four-tab `<Tabs>`).
- [x] 4. Tab panels created: `MeetsPanel`, `TimesPanel` (minus Recent meets, backlink, outer h1; "Edit time standards ›" now links to `?tab=cuts`), `CutsPanel` (minus backlink, outer h1; validity line kept below set pills), `LeaderboardsPanel`. `BOARD_CARDS` factored into `content/LeaderboardLandingContent/boardCards.ts`. `meetsUI.test.tsx` now targets `MeetsPanel` directly. All 1954 web tests pass.
- [x] 5. Redirects at `/coach/times` and `/coach/standards` in place; old `content/CoachTimesBoardContent/` and `content/CoachStandardsContent/` folders removed; `coachTimesBoardQualifyingCopy.test.tsx` points at `TimesPanel`.
- [x] 6. CoachNav cleanup: Times & cuts, Standards and Leaderboards removed from both More sheet and desktop nav; dead `TimesCutsIcon` / `StandardsIcon` dropped; `buildCoachLinks` helper and `hasAnyBoard` prop retired (CoachNav no longer takes a prop; `NavController` stops passing one). `coachNavMore` + `navLeaderboardsVisibility` tests updated.
- [x] 7. Internal link and comment updates: new panels use `/coach/meets?tab=cuts` instead of `/coach/standards`; swimmer-detail `?tab=times` deep-link comment references the Meets Times tab; `coachTimesBoard.ts` fetcher comment refreshed. (Em-dash check: all new UI copy avoids them.)
- [x] 8. Tests in place: `content/CoachMeetsContent/__tests__/tabRouting.test.tsx` (12 cases, including filter preservation across tab switches) and `filterTabPreservation.test.tsx` (2 cases, confirming filter changes inside a panel keep `?tab=`). `coachTimesBoardQualifyingCopy.test` renamed to `TimesPanel`, `meetsUI` tests target `MeetsPanel`. 1966 web tests pass; monorepo typecheck + lint + `pnpm --filter web build` green.
- [ ] 9. Manual browser verification — handed off to Hector (do not commit UI until he's checked it).

### Side-effect: API fix landed on its own (commit 10a2618)

While verifying the UI, browser surfaced a 500 on `GET /coach/standards/sets`. Root cause was a pre-existing route shadowing: `meetsRouter` and `coachStandardsRouter` both registered `GET /standards/sets` on the same `/coach` mount, Express answered with meetsRouter's shape (no `levels` / `availableCourses`), and the admin client's Zod parse kept rejecting it. Fix: deleted the meetsRouter duplicate, extended `listStandardsAdminSets` with the `onDate` filter the new-meet picker needs. Two integration tests added (`admin shape` + `onDate filter`). Shipped as its own commit so the UI branch doesn't swallow an unrelated server fix. Temporary `[coach/meets ...]` logging in `page.tsx` removed.
