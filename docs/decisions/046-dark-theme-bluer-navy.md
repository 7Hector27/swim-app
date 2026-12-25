# ADR 046: Dark theme — bluer navy palette

**Status:** accepted
**Date:** 2026-12-24
**Supersedes:** the dark-mode values in [ADR 012 — Design token system and theming](012-design-token-system-and-theming.md). Light mode is unchanged.

## Context

The dark theme originally shipped with ADR 012 was built around a near-black page (`#0B1022`) and section (`#0E1330`). In review against the Book v2 mocks (`docs/mocks/book/v2/`, Dark theme section + `dark-mode-options.png`), those surfaces read as flat black rather than navy — the brand's blue identity disappears in dark mode, cards, sections and backgrounds compress into one tone, and the accent blue (`#4566FF`) sits too close to the surface to feel like a glow.

The Book v2 dark mocks explore a "bluer navy" palette where every dark surface is visibly navy, surfaces step up by meaningful amounts (background → section → card → surface-soft), and the accent is lightened so it pops against navy instead of black.

## Decision

Adopt the bluer-navy palette site-wide for dark mode. The token *names and roles* from ADR 012 do not change; only the hex values under `:root[data-theme="dark"]` in `apps/web/src/styles/tokens.css` change.

### Palette (dark mode only)

| Role | Token | Value |
| --- | --- | --- |
| Page background | `--color-background` | `#13203D` |
| Section / hero / header | `--color-section` | `#182A52` |
| Card / surface | `--color-card`, `--color-surface-raised` | `#1B2C50` |
| Surface-soft (chips, unselected controls, icon tiles) | `--color-surface-soft` | `#243868` |
| Border | `--color-border`, `--color-divider-section` | `#2F4478` |
| Soft blue outline (open-day cards, image placeholders) | `--color-placeholder-border` | `#4C67B8` |
| Icon button background (theme toggle, menu) | `--color-icon-button-background` | `#24396E` |
| Heading / body text | `--color-heading`, `--color-text`, `--color-text-on-section`, `--color-ink` | `#EEF1FA` |
| Secondary / muted text | `--color-text-secondary`, `--color-text-secondary-on-section` | `#B2BEDC` |
| Accent (links, primary button, focus ring) | `--color-accent`, `--color-accent-on-section`, `--color-link`, `--color-button-primary-background`, `--color-focus-ring` | `#7390FF` |
| Link hover | `--color-link-hover` | `#FFFFFF` |
| Outline button border + text | `--color-button-outline` | `#EEF1FA` |
| Text on accent / primary button | `--color-on-accent`, `--color-button-primary-text` | `#13203D` |
| Text on danger | `--color-on-danger`, `--color-button-danger-text` | `#13203D` |
| Success | `--color-success` | `#4ADE80` |
| Danger | `--color-danger` | `#FF6B6B` |

### Contrast verification

All text-on-surface pairs meet WCAG 2.1 AA at 4.5:1 for body text or 3:1 for large text and non-text UI (computed from relative luminance):

- Heading `#EEF1FA` on background `#13203D` — ~14.4:1
- Text-secondary `#B2BEDC` on card `#1B2C50` — 7.4:1
- Text-secondary `#B2BEDC` on section `#182A52` — 7.6:1
- Accent `#7390FF` on card `#1B2C50` — 4.7:1
- On-accent `#13203D` on accent `#7390FF` — 5.5:1
- Button-primary-text `#13203D` on button-primary-background `#7390FF` — 5.5:1
- Button-danger-text `#13203D` on danger `#FF6B6B` — 5.8:1

The old on-accent `#FFFFFF` on new accent `#7390FF` gives only 2.93:1 and fails even the 3:1 large-text bar, which is why `--color-on-accent` and `--color-button-primary-text` flip from white to `#13203D` in dark mode. Light mode's primary button (`#FFFFFF` on `#1440F0`) is unaffected.

## Why

- The old near-black surfaces lost the brand's navy identity in dark mode; the new palette keeps every surface visibly navy, so the site reads as "dark Axiom Aquatics" rather than "dark generic app".
- Surfaces now step up by meaningful lightness increments (background → section → card → surface-soft → icon-button) instead of crowding into one tone — depth cues work.
- The lighter accent `#7390FF` reads as a glow on navy; the old `#4566FF` on near-black looked muddy. Flipping on-accent to dark navy closes the contrast gap the lighter accent opens on primary buttons.

## Rules

- **Dark colors only come from tokens, never hardcoded.** No `#...` in components, CSS modules, or Tailwind arbitrary values for dark-mode styling. If a role is missing from `tokens.css`, add the token first.
- **Gradients remain disallowed on UI**, with one documented exception: the `NextLessonHero` component uses a soft navy gradient as an intentional hero treatment. Build the gradient stops from token values (`color-mix`) rather than hardcoded hex. Any other gradient needs its own ADR.
- Light mode is not in scope for this ADR and does not change.

## Scope of the change

Only dark values in `apps/web/src/styles/tokens.css` are swapped. Component code is updated only where it hardcodes dark hex values that can't be swapped by a token change alone (hero chip and label colors in parent dashboard content, hero gradient stops, chart fallback literals, `theme-color` meta). Avatar palette dark tints are reviewed against the new card color and tweaked only where they clash.

## Alternatives considered

- **Keep the near-black palette and only lighten the accent.** Rejected — the accent would still sit against near-black and the "navy brand" problem remains.
- **A third text tier (`--color-text-dim`).** The mocks reference a `#7E8EB8` dim tone for disabled/footnote text, but no current component uses a third tier. Deferred — add the token when a component actually needs it, not speculatively.
- **Per-surface accent variants** (`--color-accent-on-card`, `--color-accent-on-section`). The new palette's surfaces are close enough in lightness that one accent reads on all of them; the existing `--color-accent-on-section` token stays, now equal to `--color-accent`.
