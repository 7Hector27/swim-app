# ADR 048: Leaderboard rework: Everyone and club boards

**Status:** accepted
**Date:** 2026-12-30

Updates the ranking, board names and season rules in [ADR 023](023-leaderboard-eligibility-and-scoring-rules.md).
Who is eligible, how ages are computed, opt-in, and `MIN_SWIMMERS_PER_EVENT_LIST = 3` are unchanged.

## Context

The homepage and the coach's Leaderboards tab now show the same podium and pool
view. Ranking only by time within an age group left most lists too small to
publish, and the final club names aren't confirmed.

## Decision

- **One config.** `packages/shared/src/lib/leaderboardBoards.ts` names the boards
  and says which league each one covers. Rename or add a board there.
- **One ranking function.** `rankLeaderboardSwims` in
  `packages/shared/src/lib/leaderboardRanking.ts`. Every list is one event in one
  course.
  - *Everyone* mixes all ages. The highest motivational cut for the swimmer's own
    age and gender comes first, then the percent past that cut. Swimmers below B
    come last, closest to B first. Events with no published cut are left off.
  - *Club boards* (Club Swim, Seahawks) split by gender and age group, fastest
    first. The cut is only a tag. They can include events without cuts.
- **Minimum of three.** On Everyone, any three opted-in swimmers in the event and
  course count, whatever their ages.
- **Summer league keeps its last year.** Seahawks uses the previous year's
  registrations until the new year has a list to show, so the board doesn't go
  blank on January 1. The add-group button on New meet uses the latest year that
  has registrations.
- **Public fields.** `GET /leaderboard/boards` returns first name, last initial,
  gender, age group, rank, time, cut, and how far the swim is from its cut. It
  never returns exact age, meet name, or anything
  about a list under the minimum. Response schemas are strict, so an extra field
  fails instead of leaking.
- **Coach fields.** `GET /coach/leaderboard/boards` adds exact age, meet name and
  the lists that are not public yet with their swimmer counts.
- **Old endpoints.** The per-board `club`, `isl` and `master` endpoints still
  exist but the web app no longer calls them.

## Consequences

- The distance from a cut uses the swimmer's own USA Swimming bracket. That set
  splits 15-16 and 17-18, so someone comparing a public 15-18 row with the
  published cuts can work out which of the two applies. It doesn't reveal the
  exact age, and younger groups sit inside a single bracket.
- A swimmer in a small age group can now appear publicly on Everyone, where before
  they needed two others of the same age group. They must still be opted in.
- The board ids stay `master`, `club` and `isl`, whatever the names become.
- "PB" and "new cut" for a meet compare only with swims before that meet's first
  day. Adding an older meet later can change its counts.
- A first swim in an event and course is not a PB, because there was nothing to
  beat. This holds everywhere: meets, the Times tab, swimmer history (coach and
  parent), achievements and milestones. The Meets screens count it as a "first
  swim" instead. It can still earn a new cut. History compares with every earlier
  swim, so a faster second swim at the same meet is a PB there, while the Meets
  screens compare only with swims before the meet.
- Swimmers with a saved swim at a meet can't be taken off its list. The API refuses
  the whole save, so the edit dialog locks them. Their swims have to be deleted first.
