# Swimmer page v4 (merged profile + progress)

Reference for `/dashboard/swimmers/[id]`. `/dashboard/swimmers/[id]/progress` redirects here. Layout, copy, hierarchy, states, motion and accessibility below are the spec. Colors in the HTML are named after tokens. Map them to `tokens.css`, and add new tokens only where noted.

Open any `.html` file to see the motion live. It respects `prefers-reduced-motion`.

## Files
- `v4-<tab>-all.png`: Overview, Skills, Starts, Times at desktop 1440, tablet 820 and phone 390.
- `v4-empty-states.png`: one empty state per tab.
- `v4-other-states.png`: partial content, loading, chart as table, swimmer switcher, keyboard focus.
- `v4-dark.png`: every tab in dark mode.
- `motion-*.gif`: entrance motion for Overview, Skills and Times on phone.

## Page structure
1. **Header** (navy, WaveDivider): back to Dashboard, avatar tile, name with the **swimmer switcher** (chevron), age and club, "Last lesson · See lessons", Edit. No Book button and no stat chips. Every number lives in exactly one place.
2. **Tabs**: Overview, Skills, Starts, Times. URL-driven (`?tab=skills`), with back/forward and deep links working. Overview is the default with no query string.
3. **Each tab leads with one navy feature block** (the main answer), then quieter white cards.

| Tab | Lead block | Then |
|---|---|---|
| Overview | "17 skills moved up since November", level distribution, recent wins | Coach note (pull quote), Working on next, Snapshot |
| Skills | Where Lily stands: rated / strongest / most room to grow, group bars | All skills with group pills |
| Starts | Dive arc with each part's grade and level name, reaction time, entry distance | Session-by-session grid with key, reaction trend, next step |
| Times | Personal best, faster since first meet, distance to next cut, chart (her range by default, "From 0" toggle) | Cuts, meet history (5 per page), golf score |

Phone specifics: Working on next is a swipe carousel (snap, peek, dots), Snapshot is a compact radar beside the callouts, pills scroll sideways with an edge fade.

## Data rules (hide, don't show blanks)
- **Coach note**: hidden entirely when there is no note. No "No note yet" card on a page with other content.
- **"To reach next level" tips** and **"Next for this start"**: hidden when there is no tip text.
- **Session-by-session grid**: needs 2+ graded starts. With 1, show the one-line "Shows up after her second graded start."
- **Cuts**: only standards that apply to her age group and course. Hide the card when none apply.
- **Meet history**: 5 per page, newest first, "1 to 5 of N swims" with prev/next. No pager with 5 or fewer.
- **Chart**: needs 2+ swims in the selected event. With 1, show the PB block without the chart.
- **Switcher**: only shown when the household has 2+ swimmers.
- Confirm each field exists in the API before building. Anything the API doesn't have is hidden, never faked.

## Empty states
- **Overview, new swimmer**: "Lily’s first evaluation is on its way." 3 steps, "Book her first lesson".
- **Skills, none rated**: explains the 1 to 5 scale and previews the groups with "0 of N rated".
- **Starts, none graded**: explains what gets graded and lists the start types as "Not started".
- **Times, no meets**: explains when times appear. Golf score still shows if it exists.
- **Loading**: skeleton in the same shapes as the lead block and first two cards. No spinner.

## Motion
All motion uses `--ease-out` cubic-bezier(0.23, 1, 0.32, 1) or `--ease-in-out` cubic-bezier(0.77, 0, 0.175, 1). It runs once on tab enter, never on re-render or scroll, and never on keyboard actions.

| Element | Motion | Duration | Delay |
|---|---|---|---|
| Lead block and cards | fade + rise 8px | 280ms ease-out | staggered 60ms |
| "17" numeral | counts up from 0 | 900ms ease-out | 120ms |
| Distribution bar, group bars, cut progress | grow from left (scaleX) | 600ms ease-out | 200ms, bars stagger 40ms |
| Chart line | draws in (stroke-dashoffset) | 900ms ease-in-out | 200ms |
| Chart points, grid cells | pop in (scale .4 to 1) | 240ms ease-out | 70ms / 50ms stagger |
| Cut line, end labels, area fill | fade | 400ms | 700ms |
| Tab change | selected pill background/color | 200ms ease-out | none |
| Buttons, chips, cards that link | scale .97 on press | 160ms ease-out | none |

Hover effects only under `(hover: hover) and (pointer: fine)`. Under `prefers-reduced-motion: reduce`, all of the above are off and everything renders in its final state.

## Accessibility
- **Tabs**: `role="tablist"`, `tab`, `tabpanel` with `aria-controls` / `aria-labelledby`. Roving tabindex, arrow keys move between tabs, Home/End jump. Each tab is also a real link (`?tab=`).
- **Skip link** to the tab panel. One `h1` (swimmer name), section headings as `h2`/`h3` in order.
- **Swimmer switcher**: button with `aria-haspopup="listbox"` and `aria-expanded`, listbox options with `aria-selected`, Escape closes, focus returns to the button.
- **Chart**: `role="group"` with a summary label. Every point is focusable (`tabindex="0"`) with its own label ("ISL Meet, Dec 18: 27.01 seconds, personal best"). Focus shows a ring and a tooltip (see the keyboard focus mock). "Show as table" swaps in a real `<table>` with a caption.
- **Grades never rely on color alone**: every cell shows its number, and screen readers hear the level name. The grid is a real table with row and column headers.
- **Numbers**: the count-up numeral is `aria-hidden`, with the final value in screen reader text. Bars that are visual only are `aria-hidden`, with values in text next to them.
- **Progress bar** to the cut uses `role="progressbar"` with values.
- **Targets**: 44px minimum for every interactive element. Focus ring is 3px `--color-accent` with a 2px offset on every focusable element.

### Contrast (WCAG AA, computed)
| Pair | Theme | Colors | Ratio | Needs | Result |
|---|---|---|---|---|---|
| Body text on page | light | `#1E2433` on `#F5F7FA` | 14.4:1 | 4.5:1 | Pass |
| Body text on page | dark | `#E8EBF1` on `#13203D` | 13.5:1 | 4.5:1 | Pass |
| Secondary text on page | light | `#4A5468` on `#F5F7FA` | 7.1:1 | 4.5:1 | Pass |
| Secondary text on page | dark | `#B2BEDC` on `#13203D` | 8.7:1 | 4.5:1 | Pass |
| Secondary text on card | light | `#4A5468` on `#FFFFFF` | 7.6:1 | 4.5:1 | Pass |
| Secondary text on card | dark | `#B2BEDC` on `#1B2C50` | 7.4:1 | 4.5:1 | Pass |
| Link / accent on card | light | `#1440F0` on `#FFFFFF` | 7.0:1 | 4.5:1 | Pass |
| Link / accent on card | dark | `#7390FF` on `#1B2C50` | 4.7:1 | 4.5:1 | Pass |
| Button text on accent | light | `#FFFFFF` on `#1440F0` | 7.0:1 | 4.5:1 | Pass |
| Button text on accent | dark | `#10131C` on `#7390FF` | 6.3:1 | 4.5:1 | Pass |
| Text on navy block | light | `#FFFFFF` on `#141A2E` | 17.3:1 | 4.5:1 | Pass |
| Text on navy block | dark | `#E8EBF1` on `#182A52` | 11.8:1 | 4.5:1 | Pass |
| Secondary text on navy block | light | `#A9B3C7` on `#141A2E` | 8.2:1 | 4.5:1 | Pass |
| Secondary text on navy block | dark | `#B2BEDC` on `#182A52` | 7.6:1 | 4.5:1 | Pass |
| Blue numerals on navy | light | `#7C96FF` on `#141A2E` | 6.3:1 | 3.0:1 | Pass |
| Blue numerals on navy | dark | `#8FA6FF` on `#182A52` | 6.1:1 | 3.0:1 | Pass |
| Green deltas on navy | light | `#4ADE80` on `#141A2E` | 9.9:1 | 4.5:1 | Pass |
| Green deltas on navy | dark | `#4ADE80` on `#182A52` | 8.1:1 | 4.5:1 | Pass |
| Secondary text on inner navy card | light | `#A9B3C7` on `#1D2440` | 7.2:1 | 4.5:1 | Pass |
| Secondary text on inner navy card | dark | `#B2BEDC` on `#1F3160` | 6.8:1 | 4.5:1 | Pass |
| Selected chip text | light | `#FFFFFF` on `#141A2E` | 17.3:1 | 4.5:1 | Pass |
| Selected chip text | dark | `#10131C` on `#E8EBF1` | 15.5:1 | 4.5:1 | Pass |
| Green 'Up' text on card | light | `#1C7A4A` on `#FFFFFF` | 5.3:1 | 4.5:1 | Pass |
| Green 'Up' text on card | dark | `#4ADE80` on `#1B2C50` | 7.9:1 | 4.5:1 | Pass |
| Grade 1 cell number | light | `#0B1022` on `#C9D3F5` | 12.7:1 | 4.5:1 | Pass |
| Grade 3 cell number | light | `#0B1022` on `#6F8BFA` | 6.1:1 | 4.5:1 | Pass |
| Grade 4 cell number | light | `#FFFFFF` on `#3D63F5` | 4.9:1 | 4.5:1 | Pass |
| Grade 3 cell number | dark | `#0B1022` on `#5B7CFF` | 5.2:1 | 4.5:1 | Pass |
| Grade 1 cell number | dark | `#E8EBF1` on `#2F4478` | 7.9:1 | 4.5:1 | Pass (fixed) |
| Grade 4 cell number | dark | `#0B1022` on `#7390FF` | 6.4:1 | 4.5:1 | Pass (fixed) |
| Grade 2 cell number | dark | `#FFFFFF` on `#3E5AA8` | 6.5:1 | 4.5:1 | Pass |
| Grade 2 cell number | light | `#0B1022` on `#9DB0F7` | 9.0:1 | 4.5:1 | Pass |
| Grade 5 cell number | light | `#FFFFFF` on `#1440F0` | 7.0:1 | 4.5:1 | Pass |
| Grade 5 cell number | dark | `#0B1022` on `#A9BBFF` | 10.1:1 | 4.5:1 | Pass |

New tokens this page needs: grade colors `--color-grade-1` to `--color-grade-5`, each with an `-fg` text pair (light and dark values in the HTML), plus `--color-card-on-section` and `--color-divider-section` if those aren't already tokens.
