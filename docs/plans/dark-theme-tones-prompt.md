# Saved prompt: dark theme "bluer navy" (run after feat/book-redesign UI is committed)

```
New branch off dev: fix/dark-theme-tones. Do this after feat/book-redesign's UI is committed (don't carry uncommitted Book work over). Plan first and show me the token diff before changing anything.

We're locking in a new site-wide dark theme: the "bluer navy" palette. Light mode doesn't change. Reference: docs/mocks/book/v2/README.md (Dark theme section), book-v2-single-*-dark.html, and dark-mode-options.png.

1. tokens.css, dark values only, mapped to our real token names by role:
   - page background #13203D
   - section / hero / header #182A52
   - card / surface #1B2C50
   - border #2F4478
   - surface-soft (chips, unselected controls, icon tiles) #243868
   - open-day outline #4C67B8
   - icon button background (theme toggle, My account) #24396E
   - text-secondary / muted, and secondary text on sections #B2BEDC
   - dimmed / disabled text #7E8EB8
   - accent (links, primary button) #7390FF
   Keep heading, body text, on-accent and danger unless contrast fails.
2. Contrast: check text-secondary on card, accent on card, on-accent on accent, and dimmed text on surface-soft (4.5:1 body text, 3:1 large or disabled). Report the numbers.
3. Find and fix hardcoded dark colors: grep the web app for dark hex values, rgba() in dark styles, and any dark-only overrides outside tokens.css. Replace them with tokens. Check the dark avatar tints (avatarPalette.ts) still read well on the new card color, and propose tweaks if they clash.
4. Lock it in:
   - Update the dark values in .claude/skills/axiom-aquatics-design so future work uses them.
   - Write an ADR in docs/decisions/ (next number) "Dark theme: bluer navy", saying it supersedes the dark values in 012-design-token-system-and-theming.md, with the palette, why (old theme read as near-black), and the rule: dark colors only come from tokens, never hardcoded.
   - Add a short note to 012 pointing to the new ADR.
5. Delete docs/mocks/book/v2/book-v2-single-phone-darkA.html and book-v2-single-phone-darkC.html (old option files).
6. Do a dark-mode pass of /, /faq, /pricing, /dashboard, /dashboard/book, /dashboard/progress, /account and the coach dashboard + coach Availability and Meets, and list anything that looks off.

Commit the docs (ADR, skill update, file deletions) as you go. Hold tokens.css and the style fixes until I've checked dark mode in the browser.
```
