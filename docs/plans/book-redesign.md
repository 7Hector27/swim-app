# /dashboard/book v2 redesign

Restyle the parent booking flow to match `docs/mocks/book/v2/`. Pure UI work. All availability, pricing, booking, batch, and recurring endpoints stay as-is — the plan is explicit where the current API already covers the mock, and flags the one place it does not.

Spec source of truth: `docs/mocks/book/v2/README.md`, the ten `sections/` images, and the full-page HTML for single / multi / recurring across phone / tablet / desktop (+ single dark).

## Scope

- **In**: `apps/web/src/content/BookCalendarContent/**`, `apps/web/src/app/dashboard/book/page.tsx` shell adjustments, new tokens in `apps/web/src/styles/tokens.css`, pricing unit tests in `packages/shared/src/__tests__/pricing.test.ts`, UI tests under `apps/web/src/__tests__/` that touch the parent book page.
- **Out**: coach-side booking (`apps/web/src/app/coach/book/**`, `CoachBookLessonContent`, coach availability, coach reschedule). Separate prompt.
- **Out**: `/apps/api/**` changes. Reusing every existing endpoint.

## Token mapping

No new tokens. The mocks use ad-hoc CSS variables; each maps to an existing token.

| Mock var | Token | Notes |
| --- | --- | --- |
| `--bg` | `--color-background` | |
| `--section` | `--color-section` | Hero + site header. |
| `--card` | `--color-surface-raised` | White card in light, navy card in dark. |
| `--border` | `--color-border` | |
| `--heading` | `--color-heading` | |
| `--text` | `--color-text` | |
| `--muted` | `--color-text-secondary` | |
| `--accent` | `--color-accent` | Blue — primary button + "Change" link + open-day count text only. |
| `--onaccent` | `--color-on-accent` | |
| `--soft` | `--color-surface-soft` | Full day + unselected length chip + time chip background. Also used wherever the mock has `--asoft` (pool icon tile, numbered rounds, schedule check ring). |
| `--onsec` | `--color-text-on-section` | |
| `--onsec2` | `--color-text-secondary-on-section` | |
| `--danger` | `--color-danger` | Full-skipped recurring pill + icon only. |
| `--sel` | `--color-heading` | Selection fill. Light: `#141A2E` (dark navy). Dark: `#EEF1FA` (near-white). Inverts automatically. |
| `--seltext` | `--color-background` | Text on selection fill. Light: `#F5F7FA`. Dark: `#0B1022`. Inverse of `--color-heading`. Contrast against the inverted `--color-heading`: ≈14:1 light, ≈18:1 dark. Clears 4.5:1 with room. |
| `--selsub` | `--color-background` with reduced opacity (likely `0.68`–`0.70`, tuned during build) | Secondary text on a selected item. No new token. Target contrast ≥4.5:1 vs `--color-heading` in both themes; if a reasonable opacity can't clear 4.5:1 in one theme I'll flag it before adding anything. |
| `--openb` | `color-mix(in srgb, var(--color-accent) 25%, transparent)` inlined on the day card border | Soft blue 1.5px outline on open day cards. No new token. |
| `--dim` | `--color-text-secondary` with reduced opacity (local to the disabled length chip subline) | Not worth a top-level token. |
| `--disabled` / `--disabledtext` | `--color-border` / `--color-text-secondary` | Disabled Confirm bar state. |
| `--secbtn` | `--color-icon-button-background` in light; `--color-surface-soft` in dark — both already give the right value from the existing tokens. | Header avatar + "My account" pill. No change needed there. |

Avatar tints (`--t1bg`/`--t1fg`/…): `apps/web/src/lib/avatarPalette.ts` already owns this. `AVATAR_PALETTE[0]` is the orange shown for Timmy, `[1]` is the green for Lily — same hex values as the mock. Reuse `paletteFor(colorIndex)` for the swimmer chips.

## Section-by-section plan

### 01 — Hero + mode tabs

**Replace**: `ModeSwitch` block that currently sits in-flow at the top of `BookCalendarContent.tsx` (~line 2157 and its render site above the card stack).

**New**: `BookHero.tsx` under `content/BookCalendarContent/`. Compact navy section (`bg-[var(--color-section)]`, `text-[var(--color-text-on-section)]`), left-aligned `<h1>` "Book a lesson." in Fraunces 600 + SOFT 100, with the three-pill tab row below it:

- `role="tablist"`, each tab `role="tab"`, keyboard nav with arrow keys + Home/End.
- Active tab: `bg-[var(--color-text-on-section)] text-[var(--color-section)]`. Inactive: `text-[var(--color-text-secondary-on-section)]`.
- Reuses the existing mode-switch handler — we wire the `ConfirmDiscardDialog` to the hero tabs the same way the inline switch does today.

**Wave**: swap the page-shell container so the hero is *inside* the page shell (not under `max-w-content`) and render `<WaveDivider from="section" to="background" />` under it. The spec heights (56 / 80 / 110 phone / tablet / desktop) already match `WaveDivider.tsx`.

**Shell change**: `apps/web/src/app/dashboard/book/page.tsx` drops the outer `mx-auto max-w-content px-page pt-10 pb-tab-safe tablet:pt-14 tablet:pb-32` wrapper. The hero spans the viewport width; `BookCalendarContent` renders its own content container inside.

**Metadata**: keep existing `metadata` export on `page.tsx`.

### 02 — Swimmers, length, pool card

**Replace**: `CalendarConfigRow.tsx` (entire component). The current chip + length + pool row stack is close in intent but the mock uses a single rounded card with three stacked sub-sections divided by hairlines. Three sub-components rendered inside one `<section>`:

**Swimmers row**
- "WHO'S SWIMMING" eyebrow (12px, 700, tracking 0.08em, `text-[var(--color-text-secondary)]`).
- Helper "Tap everyone who's swimming." (14px, muted).
- Chip grid: each chip 44px tall, pill shape, border 1.5px in the swimmer's `fill` tint, bg in the swimmer's `light`/`dark` tint. Chip body: tinted square avatar initial (`--color-surface-raised` bg, tint text) + first name + a check icon when `aria-pressed="true"`. Unpressed chip: border `--color-border`, bg transparent, muted text.
- Keep today's "add a swimmer" affordance only if we currently show one. (We don't on this page — swimmers come from `fetchSwimmers`. Nothing to add here.)

**Length row**
- Eyebrow "LENGTH" on the left; "Price for N swimmers" on the right (12px muted).
- Three chips `30 min` / `45 min` / `60 min`, each 56px tall, equal flex, column layout with title + subline.
- Enabled subline = price for current group size (`priceForLesson(duration, groupSize) / 100` formatted). Selected chip: `bg-[var(--color-ink-selected)] text-[var(--color-on-ink-selected)]`, subline in `text-[var(--color-text-secondary-on-ink-selected)]`. Non-selected enabled: `bg-[var(--color-surface-soft)] text-[var(--color-heading)]`.
- Disabled chip (duration not in `LENGTHS_ALLOWED_BY_GROUP[groupSize]`): `bg-transparent`, dashed border, dim text, subline = reason. Reasons:
  - 2+ swimmers, 30-min → "1 swimmer only"
  - 3+ swimmers, 30-min or 45-min → "1 or 2 swimmers only"
  - 4 swimmers when `allowFourKidLessons === false`, all lengths → "Contact Coach Jason" (matches current copy)
- `role="radiogroup"`, chips are `role="radio"`, keyboard arrows cycle, disabled chips are skipped.

**Pool row**
- Tappable row: pool icon on a `--color-surface-soft` tile, "POOL" eyebrow + bold pool name, "Change" link on the right in accent color.
- Opens the existing pool picker (ReviewSheet? no — the current `CalendarConfigRow` opens a modal via `PoolPickerModal`-style component; reuse that interaction).
- Keep the existing "Add your home pool" nudge rendered directly under the card when `hasHomePool === false && swimmerIds.length > 0`. Keep the 4-swimmer approval note (`needsApproval` from availability response) where the current UI shows it — the mock omits it but we're keeping functionality intact.

### 03 — Day picker + times

**Replace**: `WeekGrid` + `WeekNav` + `MonthGrid` + `PhoneDayStrip`.

Two card sections stack:

**Calendar card (day picker)**
- Top row (shared by week + month): Week/Month pill toggle on the left; month label + chevron pair on the right (desktop/tablet only; phone hides the chevrons).
- **Week view, desktop + tablet**: 7 equal-width day cards, `display:flex; gap:8px`, no past days (today is leftmost). If today is past the mid-week, we still render 7 cards starting from today — don't anchor to Sunday/Monday.
- **Week view, phone**: horizontal scroll row of 68px-wide cards with `scroll-snap-type: x mandatory; scroll-snap-align: center`. Width-based media query via `tablet:` breakpoint. Keyboard: `role="radiogroup"` on the strip, arrow keys move selection AND bring the focused card into view via `scrollIntoView({ inline: "center", block: "nearest" })`.
- **Day card states**:
  - Selected (single mode): bg `--color-heading`, text `--color-background`, count label in `--color-background`-at-reduced-opacity, 1.5px border same as bg.
  - Open and unselected: bg `--color-surface-raised`, 1.5px border `--color-accent` at ~0.3 alpha (`--openb`), count label in `--color-accent`.
  - Full / closed / not-open-yet: bg `--color-surface-soft`, text and count in dim, transparent border.
  - Today indicator: an outline on the card. In the month grid, today gets a `border-[var(--color-heading)]` ring regardless of state.
  - Multi mode selected: bg `--color-surface-soft`, 1.5px border `--color-heading`, check badge in the top-right corner (round, ink fill, white check).
  - Multi mode current (the day being timed): solid ink fill with check badge, so it pops out from the other "picked" days.
- Each card content: day-of-week label (12px 700) above a 24px Fraunces number above a count/status line.
- `role="radio"` in single + recurring modes, `role="checkbox"` in multi mode.

**Month view**: redesign `MonthGrid` + `MonthDayCell` to match the day-card state vocabulary (same selected/open/full/closed/today styles, smaller cell size, 7-column grid, with the month header replacing the Fraunces label + chevrons swapping the week/month state).

**Times section** (same card, hairline above)
- "Friday, Dec 25" headline + "Times are start times" muted right-aligned.
- Grouped by `AFTERNOON` / `EVENING`. Groups are a client-side split: `hour < 17 → morning/afternoon`, `hour >= 17 → evening`. (The current `PhoneTimeList` buckets slots in display order without grouping; we add grouping in `helpers.ts` as `groupSlotsForDisplay(slots)` returning `{ afternoon: Slot[]; evening: Slot[] }`.) Morning doesn't appear in the mock; if the API ever returns pre-noon slots they'll fall in the afternoon bucket — acceptable for now, flag as a `TODO` in `helpers.ts`.
- Grid: 3 columns phone, 4 columns tablet + desktop. 44px tall pill chips, `font-variant-numeric: tabular-nums`, `text-[15px] font-bold`.
- Chip states: default `bg-[var(--color-surface-soft)]` with border `--color-border`; selected `bg-[var(--color-ink-selected)] text-[var(--color-on-ink-selected)] border-[var(--color-ink-selected)]`. No "too-soon" chip rendering changes beyond that — same copy, same muted state (current `SlotCell` logic).
- `role="radiogroup"` with the slots as `role="radio"`.

### 04 / 05 — Bottom bar + desktop summary card

**Replace**: `BottomBar.tsx` + the desktop-only inline summary wrapper (currently rendered inside `ReviewSheet`? no — single-mode desktop uses the same `BottomBar` sticky-at-bottom; mock shows a sticky summary card in the right column instead).

**Layout split**: desktop grid becomes `grid-template-columns: 1fr 360px; gap: 24px` (from `tablet:` up). `BookSummaryCard.tsx` renders inside the right column, `position: sticky; top: 24px`. `BookBottomBar.tsx` renders on phone + tablet only (`hidden tablet:hidden desktop:hidden` is wrong — we want shown below desktop. Use `desktop:hidden` to hide on desktop).

Both contain the same information for single mode:
- Date + time range ("Fri, Dec 25 · 4:30 to 5:15 PM"). Falls back to "Pick a time" when `selectedStartsAt === null`.
- Swimmer names joined with "and" / commas, duration, price.
- Balance line: "Balance $660, $540 after" on bar; "Price / Balance after $660 → $540" stacked in the summary card.
- Primary CTA: "Confirm" on bar / "Confirm booking" on desktop card. When no time picked: bar shows disabled state (bg `--color-border`, text dim); desktop card hides nothing but the button is disabled. Insufficient balance keeps existing swap behavior (open `InsufficientBalanceModal` + `InsufficientFundsActions`). Rendering is identical to today's logic.

**Multi + recurring**: same two components, driven by mode. Phone/tablet uses `BookBottomBar`, desktop uses `BookSummaryCard`. Totals:
- Multi: title "3 lessons · Dec 25, 29, 30", subtitle "Timmy and Lily · 45 min each · $360". Button "Book 3".
- Recurring: title "Tuesdays · 4:30 PM · 3 lessons" (counts only non-skipped), subtitle "Timmy and Lily · 45 min · $360" (price excludes skipped weeks), button "Book 3".

**Phone sticky slide-up animation**: when `selectedStartsAt` goes `null → string` for the first time per session, transform the bar from `translateY(100%)` → `translateY(0)` over 200ms `--ease-out`. On subsequent time changes, no animation. One `useRef<boolean>(false)` flag flipped the first time a time is picked. Reduced motion: skip.

### 06 / 07 — Multiple dates mode

**Replace**: `BookCalendarContent.tsx` multi-mode render branch (the `multiplePicks` renderer, lines ~ReviewSheet handoff) and the related sections of `WeekGrid` that handle multi-selection.

**Behavior reuse**: `multiplePicks: MultiplePick[]` state + `previewBatchAction` + `submitBatchAction` already exist in `actions.ts`. We only restyle; state shape stays the same.

- Day picker: same component as 03, but in multi mode day cards become `role="checkbox"` and multi-select, with the check-badge + accent-soft "picked but not current" state and the solid ink fill on the day whose time is being chosen.
- Helper under the day strip: "Tap every day you want. Pick a time for each."
- Times section shows the times grid for the currently-focused day only. Day under-headline changes from "Times are start times" to "Picking a time for this date".
- New card `BookDatesList.tsx` under `content/BookCalendarContent/`: "YOUR DATES" eyebrow, right-aligned "N lessons" count, numbered rows with the pick summary and an X button that calls the existing `removeMultiplePick(date)` handler. Numbered circle on `--color-surface-soft` tile. Dividers via `border-t-[var(--color-border)]`.

### 08 / 09 — Recurring mode

**Replace**: the recurring-mode render branch of `BookCalendarContent.tsx` (which today uses `WeekGrid` in a different mode plus pattern pickers) with:

**Weekday picker card** (`BookRecurringControls.tsx`)
- "EVERY" eyebrow + 7 equal-width day chips (Mon–Sun). Selected: ink fill. Open (not selected, not closed): `--color-surface-raised` + 1.5px soft-blue border. Closed: dashed border, bg transparent, dim text, disabled.
- "Mondays and weekends are closed." subcopy when there are closed weekdays. Pull from existing closures + pool-closure yearly data.

**Time grid for the chosen weekday**: same two-group AM/PM layout as section 03, driven by a sample lookup (the first non-full week's availability for that weekday — same query already made by the current recurring pattern preview).

**Start-date + length row**
- "STARTS" eyebrow + "Tue, Dec 29" bold + "Change" link on the right that opens a small date picker (the existing flow's start-date affordance restyled). Default = first eligible weekday ≥ today.
- "FOR" eyebrow + three pills: `4 weeks` / `8 weeks` / `12 weeks`. Selected = ink fill. Drives `recurringWeeks`.

**Schedule preview card** (`BookRecurringSchedule.tsx`)
- "YOUR SCHEDULE" eyebrow + right-aligned "N of M open" count.
- Row per computed date. Open rows: green check round in `--color-success` tones (matches the `AVATAR_PALETTE[1]` green tint — reuse `bg-[var(--color-success)]/15 text-[var(--color-success)]`), bold date, time on the right.
- Full/skipped rows: `!` icon in a red-outlined round, muted date, "Full, skipped" pill in `--color-danger` outline only (no filled bg — that's what `--dangerbg: transparent` encodes). Keep the `border-[var(--color-danger)] text-[var(--color-danger)]` outline style; do not introduce a new token.
- Footer explainer line: "Jan 12 is already full, so it's skipped. You can book a makeup for that week."

**Counts in the summary + bar**: only include non-skipped weeks in price + lesson count. The batch submit endpoint already enforces this (it skips full weeks server-side today per `previewBatchAction` behavior), so the client total matches what server charges.

### 10 — Full-day empty state

When the current `selectedDate` has `dayState === "fully_booked"`, replace the times section with the empty block (per `10-full-day-*`):

- "Today is fully booked" heading (16px 700 heading color).
- "The next open day is {nextOpenDay}." muted subcopy.
- Outlined pill button `Jump to {nextOpenDay}` (`border-2 border-[var(--color-heading)]`) that sets `currentDate = nextOpenDate`.
- Bottom bar / summary card: "Pick a time" title, disabled Confirm.

**Finding the next open day**: `apps/web/src/content/BookCalendarContent/actions.ts` already has `findFirstAvailableDayAction` which scans 11 weeks forward. We call it on mount + whenever the current day is `fully_booked`, store the resulting date, and render the "Jump to" button. **No new API endpoint needed.** If the action returns `null` (nothing open in the 11-week window), the empty state falls back to "No open days in the next 11 weeks." with no jump button — graceful.

## API considerations

Every section can be built on the current API. Explicit assurances:

- **Single booking**: `POST /lessons` + `createBookingAction`. No change.
- **Multiple dates**: `POST /lessons/batch/preview` + `POST /lessons/batch` (`previewBatchAction` / `submitBatchAction`). No change.
- **Recurring**: same batch endpoints with the pattern payload. No change.
- **Availability + "open" count**: `GET /lessons/available-range` already returns `dayState` + slot counts; the "N open" label is `slots.length` or an equivalent field already on the response.
- **Full-day → next open**: `findFirstAvailableDayAction` already exists (walks the range endpoint forward). No new endpoint.
- **Insufficient balance**: `POST /lessons/batch` 422 handling already wires into `InsufficientBalanceModal`. Retained.

Nothing in the mock asks for a field the current API cannot return.

## State + helpers

- Keep the current state model in `BookCalendarContent.tsx`. The only new piece of state is a `useRef<boolean>` tracking "has the bar been slid up yet this session" for the first-time-pick slide animation.
- Add `groupSlotsForDisplay(slots)` → `helpers.ts`. Returns `{ afternoon, evening }` split at 17:00 LA.
- Add `formatSwimmerListShort(names)` → `helpers.ts`. Returns "Timmy and Lily" / "Timmy, Lily, and Ava" (Oxford comma) for use in the bar + summary card.
- Add `nextOpenDayLabel(date)` for the "Jump to Fri, Dec 25" copy — short weekday + "Mon DD" via existing date utilities.
- No changes to `batchHelpers.ts`, `actions.ts`, `useWeekPrefetch.ts`.

## Design + token rules

- Never a raw hex in the TSX. All colors come from token classes (`bg-[var(--color-…)]` or Tailwind arbitrary-value classes that reference the CSS vars).
- Blue only on the primary Confirm button, "Change" link, and the open-day "N open" count text. Everything else selected uses ink.
- Fraunces 600 with SOFT 100 on every heading element (`font-heading` + `font-variation-settings: 'SOFT' 100, 'WONK' 0` — reuse the existing utility class in `globals.css`).
- 12px floor on all text, 44px floor on every tap target. Length chips at 56px, day cards at 84px — already above the floor.
- Dark mode: all new components must render against `data-theme="dark"`. Match `book-v2-single-*-dark` where it applies. The new tokens above include dark values.
- Mobile-first. Only `tablet:` (769px) and `desktop:` (1248px) breakpoints.

## Animation gate (per each new animated element)

Running the gate from `.claude/skills/animate` on each motion piece:

1. **Mode-tab underline / active pill swap** — should animate? Yes, selection feedback. Purpose: confirm the tap landed. Tool: CSS transition on `background-color` + `color`. Duration 160ms, `--ease-out`. Interrupt: next tap wins. Exit: implicit. Keyboard: unchanged. ✅
2. **Length chip + day card + time chip selection swap** — same gate. CSS transition on `background-color` + `color` + `border-color` 160ms `--ease-out`. ✅
3. **Press feedback** — `.press` class with `transform: scale(0.97)` on `:active`, 160ms, `--ease-out`. Scoped to pointer devices so keyboard focus doesn't trigger it. ✅
4. **Time grid crossfade when day changes** — should animate? Yes, the whole grid swaps. Purpose: soften the content jump. Tool: CSS opacity transition on a keyed container (React key = `selectedDate`), 180ms `--ease-out`. On key change, the outgoing grid fades out then the incoming fades in (via `--ease-out` on opacity using a short double-RAF or `view-transition-name`? **Decision**: simplest path is a single opacity transition on the container that re-mounts on day change, starting at `opacity: 0` and ending at `opacity: 1`. No outgoing fade — the new content fades in over the stale layout, which is identical during the swap since the grid shape is the same height. Keeps implementation to ~5 lines of CSS. ✅
5. **Phone bar slide-up on first pick** — Purpose: draw attention to the new action. Tool: CSS `transform: translateY` on the sticky container, 200ms `--ease-out`. One-shot per session via ref flag. Reduced motion: skip transform, render in place. ✅
6. **Hover states** — only inside `@media (hover: hover) and (pointer: fine)`. Day card hover darkens the border; time chip hover brightens the border. 160ms `--ease-out`. ✅
7. **Reduced motion** — a global `@media (prefers-reduced-motion: reduce)` block in each new module CSS sets `transition: none` on the `.press` + grid + bar transforms. No keyframe animations exist to kill. ✅

No keyframes. No layout shifts. No `transition: all`. Every transition targets a specific property.

## Accessibility

- Mode tabs: `role="tablist"`, each `role="tab"`, `aria-selected` on active, `tabindex` roving. Arrow left/right + Home/End.
- Length, day (single + recurring), time: `role="radiogroup"` with child `role="radio"`, `aria-checked`, arrow keys cycle. Disabled chips get `aria-disabled="true"` and are skipped in rove.
- Multi-date day picker: `role="group"` containing `role="checkbox"` cards with `aria-checked`. Space toggles.
- Swimmer chips: `<button aria-pressed={bool}>` — simple toggle buttons, tab-traversable.
- Phone day swipe strip: keyboard shows the focused card by `scrollIntoView` on each arrow press. Focus ring visible on every card via `focus-visible` on a 2px `--color-focus-ring` outline.
- "Change" (pool) is a link. The visual arrow isn't interactive separately.
- Phone bottom bar when disabled: button is a `<button disabled>` — screen-reader-reachable but not focusable via Tab? Keep focusable so a user can hear "Confirm, dimmed, Pick a time". Pre-submit state announcement handled by the existing `aria-describedby` wiring (keep as-is).

## Testing

Unit tests live in `apps/web/src/__tests__/` and `packages/shared/src/__tests__/`. Full names:

**packages/shared/src/__tests__/pricing.test.ts** (extend, don't rewrite)
- Already covers `priceForLesson` × `LENGTHS_ALLOWED_BY_GROUP`. Add assertions on the exact dollar strings expected in the UI for 1/2/3/4 swimmers × 30/45/60 to pin the mapping used by the length chip subline.

**apps/web/src/__tests__/bookLengthChips.test.tsx** (new)
- 1 swimmer: all three lengths enabled with `$60 / $90 / $120`.
- 2 swimmers: 30-min disabled with reason "1 swimmer only"; 45 + 60 enabled with `$120 / $160`.
- 3 swimmers: 30 + 45 disabled with "1 or 2 swimmers only"; 60 enabled with `$216`.
- 4 swimmers with `allowFourKidLessons=false`: all chips disabled with "Contact Coach Jason".
- 4 swimmers with `allowFourKidLessons=true`: 60-min enabled only with `$288`.
- Keyboard arrow cycles only enabled chips.

**apps/web/src/__tests__/bookBottomBarTotals.test.tsx** (new)
- Single, time unset: title "Pick a time", Confirm disabled, no balance line.
- Single, time set: shows "Fri, Dec 25 · 4:30 to 5:15 PM", price, "Balance $660, $540 after".
- Multi with 3 picks: "3 lessons · Dec 25, 29, 30", `$360`, "Book 3" button.
- Recurring with 4 weeks, 1 skipped: title "Tuesdays · 4:30 PM · 3 lessons", price reflects 3 lessons not 4, "Book 3" button.
- Insufficient balance: Confirm swaps to funds actions (existing modal flow preserved).

**apps/web/src/__tests__/bookEmptyDay.test.tsx** (new)
- `dayState=fully_booked` + `findFirstAvailableDayAction` returns `"2026-12-25"` → renders "Today is fully booked" + "The next open day is Fri, Dec 25." + "Jump to Fri, Dec 25" button that updates `currentDate`.
- `findFirstAvailableDayAction` returns `null` → fallback copy, no Jump button.

**Existing tests that break and need fixes**
Expected churn in these; same assertions reshaped to the new markup:
- `bookCalendar.test.tsx`: slot selection interactions (new SlotCell markup).
- `bookCalendarMonth.test.tsx`: month cell states (new MonthDayCell).
- `batchBookModes.test.tsx`: multi + recurring mode entry points (new hero tabs instead of inline switch).
- `bookCalendarLengthAutoSwitch.test.tsx`: already tests the shared pricing logic — if assertions target only data values they survive; if they probe CSS classes they get updated.
- `bookInsufficientBalance.test.tsx`: tests the modal flow, not the bar styling — should survive. Re-check after bar refactor.

No new integration tests. Backend is untouched.

## Implementation order (commit-level)

Commit policy: only docs, pure logic/helpers, and tests commit as I go. Every UI commit is held until it's been checked in the browser.

**Commit as I go**

1. **docs(mocks)**: delete `docs/mocks/book/book-pool-choice.html`, add `docs/mocks/book/v2/`.
2. **docs(plan)**: this file.
3. **feat(shared/web): book v2 pure helpers + tests**: `groupSlotsForDisplay`, `formatSwimmerListShort`, `nextOpenDayLabel` in `helpers.ts`; pricing-test extensions in `packages/shared/src/__tests__/pricing.test.ts`. Unit tests next to each helper.
4. **test(web): book v2 UI tests** (added alongside each UI step, held in the working tree until the UI step is approved; may land in one combined test commit at the end if preferred).

**Held — no commit until browser-approved**

5. Hero + mode tabs + page shell.
6. Setup card (swimmers, length, pool).
7. Day picker + times (single mode).
8. Confirm bar + desktop summary card.
9. Fully-booked day empty state.
10. Multiple-dates mode.
11. Recurring mode.
12. Dead-code cleanup (`Legend`, superseded `PhoneTimeList`, old callers).

Nothing is pushed.

## Open questions

- **Scroll-snap swipe strip + arrow-key focus**: the mock implies swipe-only. The task spec requires keyboard support with arrow keys. The plan supports both — pointer swipe + keyboard arrows + `scrollIntoView`. If the keyboard interaction feels wrong in practice we'll iterate.
- **Recurring "Open most weeks"**: the mock shows that caption under the weekday heading. Current recurring preview knows per-week availability. We can compute "Open M of N weeks" and show `Open N of N` → "Open every week" / "Open most weeks" / "Open some weeks" copy, or just drop the copy. **Decision**: show the exact count ("3 of 4 open") to match the mock's schedule preview header; drop the "Open most weeks" subhead under "Tuesdays".
- **4-swimmer gating copy**: the current UI says "Contact Coach Jason" on disabled length chips when `allowFourKidLessons=false`. Keeping that as the reason text in the dashed disabled state. The mock's example subline is "1 swimmer only" which is the 2-swimmer / 30-min case; we extend the pattern.
