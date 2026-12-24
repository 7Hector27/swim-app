# Plan: Returning-family state on the parent dashboard

**Status:** Planning
**Branch:** `feat/dashboard-returning`
**Base:** stacked on `fix/parent-side-fixes` (depends on the `NextLessonHero` shell extracted there). Merge `fix/parent-side-fixes → dev` first, then rebase/retarget this branch onto `dev` before opening its PR.
**Mocks:**
- `docs/mocks/dashboard/dashboard-returning.html` (desktop)
- `docs/mocks/dashboard/dashboard-returning-phone.html` (phone)

---

## Overview

Add a "returning family" variant of `/dashboard`. It replaces the Next Lesson hero with a "Keep it going" hero, and the Coming Up list with an empty-state card, when the household has **at least one completed lesson AND no upcoming lessons**. Everyone else keeps the current dashboard unchanged.

The hero celebrates the most recent completed lesson's swimmer, names what they just mastered and the next skill to work on, and drives a single action: book the next lesson.

---

## State selection

A household is in the "returning" state when, at request time:

- `upcomingLessons.length === 0` (`fetchUpcomingLessons` already loaded), **and**
- At least one swimmer in the household has a `lastPastLesson` (see below).

If either condition fails → render the existing dashboard with no changes.

The selector is a pure function (`selectReturningState`) that takes the summaries + upcoming lessons + today and returns one of:

- `{ kind: "normal" }`
- `{ kind: "returning", featured: FeaturedSwimmer }`

`featured` is the swimmer with the most recent `lastPastLesson`. Ties (unlikely in practice) are broken by swimmer id to keep rendering stable.

---

## Data layer (one endpoint, no new routes)

Extend `GET /swimmers/me/summary` (and `ParentSwimmerSummary` in `packages/shared/src/schemas/meets.ts`) with four new nullable per-swimmer fields:

```ts
lastPastLesson: { startsAt: string } | null                           // ISO
recentlyMasteredSkill: { skillName: string; masteredOn: string } | null  // YYYY-MM-DD, within last 30 days
nextSkill: { skillName: string } | null
skillsRated: { rated: number; total: number } | null
```

### How each field is computed

**`lastPastLesson`** — one query joining `lesson_swimmers → lessons` with `household_id = :householdId AND status IN ('approved', 'completed') AND end_time <= now`, grouped by swimmer id (`DISTINCT ON (lesson_swimmers.swimmer_id) ... ORDER BY swimmer_id, lessons.starts_at DESC`). The rule mirrors `/dashboard/lessons?filter=past` (status-agnostic on `end_time <= now`) narrowed to statuses where the lesson actually happened: `approved` (the `/internal/cron-tick` auto-complete pass may not have run yet) and `completed`. Excludes `canceled`, `declined`, `expired` (never happened) and `no_show` (didn't attend — "Keep it going" would be wrong). Returns the most recent such lesson per swimmer.

**`recentlyMasteredSkill`** — focused query against `skill_ratings` + `evaluation_sessions` + `catalog_skills`: for each swimmer, find the earliest session_date per skill where `grade = MASTERY_LEVEL` (first-mastery semantic, matching the ScoreHistory `skill_mastered` milestone), then pick the most recent such event within the last 30 LA days. Only non-voided, non-superseded ratings participate. Null when no mastery in the window.

**`nextSkill`** — first catalog skill in display order (`skill_categories.sort_order`, then `skills.sort_order`) that the swimmer has **no current rating for at all**. Rated-but-below-mastery skills are excluded because the user is already working on them — "Next up" is specifically the first untried skill. Falls back to `null` only when every active catalog skill has been rated.

**`skillsRated`** — `{ rated, total }` where `rated` = `COUNT(DISTINCT skill_id)` of non-voided, non-superseded ratings for the swimmer and `total` = count of active catalog skills. Null when the swimmer has never been evaluated (so the hero hides the chip).

Selecting the **featured swimmer** on the client: iterate `summaries`, pick the one with the newest `lastPastLesson.startsAt`. If none, fall back to `kind: "normal"`.

### Why not a separate `GET /household/recent` endpoint

CLAUDE.md asks us not to introduce abstractions beyond what the task needs, and the user-facing instruction is "reuse existing queries, don't add new endpoints unless you have to." The summaries route is already the dashboard aggregator — one more query + three nullable fields is the smallest change.

---

## Scope

**In:** returning-state detection, hero, empty-booked Coming Up card, state selection + copy + animation.

**Out:** swimmer-card redesign (progress ring, "WORKING ON" row, "Next up" subline). The mocks show the redesigned card but it isn't built; a separate branch will land it. This branch does not touch `SwimmerCard.tsx`.

**`nextSkill` definition:** the first catalog skill in display order whose current grade is `null` or below `MASTERY_LEVEL`, whether it comes before or after the most-recently-mastered skill. If every skill is mastered, `nextSkill` is `null` and the hero uses the fallback copy.

---

## Components

### New

`apps/web/src/content/ParentDashboardContent/ReturningFamilyHero.tsx` — client component. Reuses the existing `NextLessonHero` shell so the ambient motion (bubbles, waves, glow, one-shot fade-in, reduced-motion handling) stays in one place. Props:

```ts
interface Props {
  firstName: string;
  pronoun: "he" | "she" | "they";
  pronounPossessive: "his" | "her" | "their";
  lastLessonShortDate: string;      // "Dec 17" — formatted on the server
  masteredSkillName: string | null; // null → fallback body
  nextSkillName: string | null;     // null → fallback body
  skillsRated: { rated: number; total: number } | null; // null → hide line
  bookHref: string;                 // /dashboard/book?swimmer=<id>
}
```

Internal: owns the content stagger (`.nl-enter-*`) and the check-icon stroke-dashoffset draw. The outer `NextLessonHero` already handles the card entrance fade + translateY.

### Edited

`ParentDashboardContent.tsx`
- Call `selectReturningState(summaries, upcomingLessons, now)`.
- If `returning`: render `<ReturningFamilyHero ... />` in place of `<NextLessonCard />`, and render the empty-booked section in place of `<UpcomingLessonsCard />`.
- Reserve the hero's min-height so swapping between loading placeholder and returning state doesn't shift layout (`min-h-[<h>]` on the hero slot, where `<h>` matches the measured returning-state height at each breakpoint).

`SwimmerCard.tsx` — **only if the swimmer-card redesign is in scope** (see data gap above). Changes the "Next up" subline from "Starting at tomorrow's lesson" to "At <pronoun> next lesson" when in the returning state. The card already receives `summary` via its props; we'd either thread `isReturning: boolean` or derive it locally from `hasUpcomingLesson === false`.

### Removed from this state

- `<NextLessonCard />` — not rendered when returning.
- `<UpcomingLessonsCard />` — replaced by the empty-booked card.

---

## Copy

**Hero — happy path:**
- Eyebrow tags: `KEEP IT GOING` and `Last lesson <short date>` (e.g. `Last lesson Wed, Dec 17`)
- Headline: `<FirstName> is on a roll.`
- Body: `<He|She|They> just mastered <skill>. Next up is <next skill>, so book <his|her|their> next lesson while it's fresh.`
- Skills line: `<rated> of <total> skills rated` (hidden if no ratings)
- Button: `Book next lesson`

**Hero — fallback (no mastery in last 30 days OR no next skill):**
- Eyebrow tags unchanged
- Headline: `Keep <FirstName>'s progress going.`
- Body: `Book the next lesson to keep building on what <he|she|they> learned.`
- Skills line: hidden if nothing is rated, shown otherwise
- Button: `Book next lesson`

**Coming Up — empty-booked card:**
- Header: `Coming up` on the left, `Past lessons` → `/dashboard/lessons?filter=past` on the right (replaces "See all")
- Body: `Nothing booked right now`
- Sub: `Regular lessons keep the progress steady. Pick a time or set up a weekly spot.`
- Button: `Book the next lesson` → `/dashboard/book`

Compliance: no em dashes anywhere.

### Pronouns

Swimmer `sex` is `"male" | "female"` and is required (`packages/shared/src/schemas/swimmer.ts:8-9`). So the "their" fallback the user asked for only applies when `sex` is somehow missing — which shouldn't happen for an existing household swimmer. The pure selector will still handle it (pass `pronoun: "they"` / `pronounPossessive: "their"`) so the copy stays coherent if it ever does.

Pronoun map:
| `sex`    | pronoun | possessive |
|----------|---------|------------|
| `male`   | he      | his        |
| `female` | she     | her        |
| (none)   | they    | their      |

---

## Animation

Gated against the `animate` skill. Every item below passes the frequency (occasional) + purpose (feedback / preventing jarring change) gate.

- **Hero mount** — provided by `NextLessonHero`. Shortening the shared shell's `nlIn` keyframe from 500ms to **240ms** with `--ease-out` so both the normal and returning hero variants feel identical. Does not re-run on parent re-render because CSS animations only fire on element insertion.
- **Inner stagger** — tags, headline, body, skills line, button. Each child fade+translateY(6px→0) over 180ms `ease-out`, starting at `delay = 120ms + index * 40ms` (hero shell takes ~120ms to settle before stagger begins). Pure CSS: use `.nl-enter-<n>` classes that bind `animation-delay` by nth position. No JS state.
- **Check icon draw** — SVG with `stroke-dasharray` + `stroke-dashoffset`. Starts hidden (`stroke-dashoffset: <length>`) and animates to `0` over 300ms `ease-out` at a delay of `120ms + 4 * 40ms + 60ms` (right after the skills line slides in). One-shot.
- **Buttons** — "Book next lesson" (hero) and "Book the next lesson" (empty card): `transform: scale(0.97)` on `:active` with 160ms `ease-out` on `transform`. `:hover` effects (opacity nudge) wrapped in `@media (hover: hover) and (pointer: fine)`.
- **Loading-to-returning crossfade** — when the dashboard swaps from a skeleton to the returning hero, the slot has `min-height` reserved at both mobile/tablet/desktop breakpoints so there's no layout jump. The content itself is just the normal mount fade — no explicit crossfade needed because the skeleton is conditionally rendered and its unmount + the hero's mount both run `opacity 0→1`, producing an implicit crossfade.
- **No** scroll reveals, hover lifts, looping bubble anims (bubbles are already in `NextLessonHero` and gated by reduced-motion there).
- **`prefers-reduced-motion`** — the shell already handles ambient layers. The hero's inner stagger + check-icon draw also reset to `animation: none` under reduced motion. The one-shot card fade is kept to the `NextLessonHero` module's existing behavior (disabled under reduced motion).

Tokens used: `var(--ease-out)` for all enter/exit animations; no raw cubic-bezier.

---

## Design

Tokens only, no raw hex. Dark mode confirmed to work because:
- The hero shell colors are already dual-themed in `NextLessonHero.module.css` (`[data-theme="dark"] .card`).
- All new UI uses `bg-surface-raised`, `border-border`, `text-text`, `text-text-secondary`, `text-heading`, `text-accent`, `bg-button-primary-background`, etc. — the same palette classes used by the normal dashboard.
- The "KEEP IT GOING" pill in the hero sits on the dark gradient, so it uses translucent-white (`bg-white/18`) + bold uppercase, matching the existing `NEXT LESSON` pill styling. The `Last lesson <date>` pill uses `bg-[--color-accent-tonal]` or equivalent token — I'll verify there's a tonal token for `#DCE3FF`; if not, I'll stop and ask before introducing one.

Type scale snaps to the site's six sizes (`text-xs|sm|base|lg|2xl|4xl`). No one-off font sizes.

---

## Tests

Co-located with other dashboard helpers under `apps/web/src/__tests__/`:

- `parentDashboardSelectReturning.test.ts` — unit tests for `selectReturningState`:
  - no completed lessons → `normal`
  - 1+ upcoming lessons → `normal`
  - completed lessons + no upcoming → `returning` with the newest-completed swimmer as featured
  - mastery outside the 30-day window → featured but with `masteredSkillName: null` (fallback copy branch)
  - no `nextSkill` → fallback copy branch
  - no `lastEvaluatedOn` (new swimmer) → `skillsRated` is null
- `parentDashboardReturningCopy.test.ts` — unit tests for the copy builder:
  - `"male"` → `he / his`, `"female"` → `she / her`, missing → `they / their`
  - happy-path sentence assembly
  - fallback sentence assembly for each branch (no mastery, no next skill)

Both are plain unit tests on pure functions — no DOM, no server. Vitest, matches the existing `parentDashboardHelpers.test.ts` style.

No backend integration tests needed: the new fields on `/swimmers/me/summary` are straightforward extensions of the existing query; the selector logic lives client-side.

---

## Commit plan

As the user requested, backend + pure logic ship as commits; UI waits for review.

1. `feat(shared): add lastCompletedLesson, recentlyMasteredSkill, nextSkill to ParentSwimmerSummary`
2. `feat(api): extend /swimmers/me/summary with returning-state fields`
3. `feat(web): add selectReturningState helper + pronoun/copy builder + tests`
4. *(hold)* `feat(web): render returning-family hero and empty-booked card on /dashboard` — commit only after visual review

No push until the UI commit lands and you've signed off. `pnpm test:integration` runs once before the eventual PR.

---

## Resolved decisions

1. Swimmer-card redesign: **out of scope** on this branch; separate branch later.
2. `nextSkill`: first catalog skill in display order that the swimmer has **no current rating for**. Rated-but-below-mastery skills are excluded. If every skill is rated → `null` → fallback copy. (Revised from the original definition after dev data showed the looser rule always returned the first catalog skill for everyone — see comment in `parentProgress.ts` query 7.)
3. Hero entrance: shared shell shortened to **240ms** with `--ease-out`.
4. `lastPastLesson` (renamed from `lastCompletedLesson`): the `completed` status alone was too narrow — the `/internal/cron-tick` auto-complete pass hadn't flipped past-approved lessons yet on dev data. Rule now matches what the rest of the app uses for "past lesson": `status IN ('approved', 'completed') AND end_time <= now`.
