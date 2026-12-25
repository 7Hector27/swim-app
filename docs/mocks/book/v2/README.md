# Book page v2 reference mocks

Reference for the `/dashboard/book` redesign. Layout, hierarchy, copy and behavior are the spec. Colors in the HTML are CSS variables named after the design tokens; map them to `tokens.css`, never hardcode hex.

- `book-v2-all.png` is the overview: Single light, Single dark, Multiple dates, Recurring. Each row has desktop 1440, tablet 820 and phone 390.
- Full pages: `book-v2-<mode>-<layout>-<theme>.html` (+ `.png`). Modes: `single`, `multi`, `recurring`.
- Sections: `sections/NN-<section>-<layout>-<theme>.png`. Each HTML section also has a `data-section` attribute.

## Sections

| # | Section | Files | Notes |
| --- | --- | --- | --- |
| 01 | Hero + mode tabs | `01-hero-tabs-*` | Compact navy hero, title + Single / Multiple dates / Recurring pill tabs. WaveDivider into the page background at spec heights (56 / 80 / 110). |
| 02 | Swimmers, length, pool | `02-swimmers-length-pool-*` | Swimmer chips in their avatar tint, multi-select. Length buttons show the price for the current group size. Lengths not allowed for the group are dashed and disabled ("1 swimmer only"). Pool row with Change. |
| 03 | Day picker + times | `03-day-picker-times-*` | Starts at today, no past days. Phone: swipe row of day cards. Tablet/desktop: 7 cards with week arrows. Times grouped Afternoon / Evening in a 3-column (phone) or 4-column grid. |
| 04 | Bottom bar (phone, tablet) | `04-bottom-bar-*` | Pinned to the bottom. Date and start-end time, swimmers, length, price, balance after. Confirm disabled with "Pick a time" until a time is chosen. |
| 05 | Summary card (desktop) | `05-summary-card-*` | Sticky right column. Replaces the bottom bar on desktop. |
| 06 | Multiple dates: day picker | `06-multi-day-picker-*` | Days are checkboxes with a check badge. The day you're picking a time for is solid; other picked days are outlined. |
| 07 | Multiple dates: list, summary, bar | `07-multi-dates-list-*` | "Your dates" list with numbered rows and remove buttons. Totals: "3 lessons", "3 lessons × $120", "Book 3 lessons". |
| 08 | Recurring: controls | `08-recurring-controls-*` | Weekday (closed days dashed, disabled), time grid for that weekday, start date, length 4 / 8 / 12 weeks. |
| 09 | Recurring: schedule, summary, bar | `09-recurring-schedule-*` | Preview of each date. Full weeks show "Full, skipped" in the danger color and are not charged. |
| 10 | Full day picked | `10-full-day-*`, `book-v2-single-full-phone-light` | "Today is fully booked" + "Jump to <next open day>". Bottom bar disabled with "Pick a time". |

## Dark theme (locked in)

Dark mode uses the "bluer navy" palette site-wide: page `#13203D`, section/header `#182A52`, card `#1B2C50`, border `#2F4478`, surface-soft `#243868`, open-day outline `#4C67B8`, icon buttons `#24396E`, muted text `#B2BEDC`, dim text `#7E8EB8`, accent `#7390FF`. Light mode is unchanged. `dark-mode-options.png` shows how it compares to the old near-black theme.

## Swimmer chips

Selected chips use the same ink style as every other selection, for every swimmer (no per-swimmer tints). See `swimmer-chips.html`.

## Times

Every slot shows AM/PM ("4:30 PM"), with the AM/PM at 12px and slightly muted.

## States shown

- Selected: ink fill (`--color-heading` in light, light fill with dark text in dark). Blue is only for the main button and links.
- Open day: card with a soft blue outline and the open count. Full, closed: soft surface, muted text.

## Placeholders

Balance $660, the closed days (Mondays and weekends), open counts, and swimmer names are sample data. Pricing uses the real rates: 2 swimmers at $160/hr.
