# ADR 047: Coach swimmer page: skill status rules and evaluation-date order

**Status:** accepted
**Date:** 2026-12-30

## Context

The coach's swimmer page flags skills that need attention. Overview, Skills and
Evaluations all show those flags, so the rules need one home. The skill tree is
also about to change, so the rules can't name skills, groups or levels.

## Decision

`packages/shared/src/lib/skillStatus.ts` holds the rules. They work only from
data passed in: ratings, the built-on graph and sort order. A skill has at most
one status, checked in this order:

1. **Slipped.** A rating was lower than the last one in the same context (drill,
   practice or race), and no later rating in that context is back at the level
   it dropped from. Repeating the lower level doesn't clear it. A slip ages out
   30 days after the drop, and a drop after that starts a new slip from its own
   level and date. With slips open in two contexts, the newest drop is shown.
2. **Waiting.** The skill is Developing or lower, and a skill it is built on is
   too, at the same level or lower. The deepest one is named. Unrated skills
   don't count.
3. **Holding.** Developing or lower for two or more rated sessions in a row.

Not legal and no concept both rank below level 1. A per-side skill uses its
weaker side. Voided and superseded ratings are dropped first.

Overview lists slipped skills only. Waiting and holding are filters on the
Skills tab.

**Order by evaluation date.** This page sorts ratings by the date of the
evaluation, then by when they were entered. An evaluation typed in late never
passes for the newest one.

**One count of rated skills.** Snapshot, This season and the Skills tab count the
same skills: each one in a skill group once, with a start as one skill instead
of its parts. Overall skills and skills still at no concept are left out.

**Moved up this season.** A skill moved up when it is rated higher now than at
the start of the season, or than its first rating if that came later. Being
rated for the first time is its own count, and a skill is in one of the two at
most.

**Change since the first evaluation.** A group's up or down compares only the
skills rated in both its first and latest evaluations. New skills often start
low, and would look like a drop. With no skill in both, nothing is shown.
The Snapshot bar is the current average of every rated skill, so it shows no
starting point: the two would cover different skills. The radar's dashed outline
is the current average less the same change, so its gap always matches the
label. It has no point for a group without skills in both.

**Cuts.** The Times tab and Achievements share `reachedCutIndex` and the same
ladder: the cuts valid today, for the swimmer's age group today. Achievements
therefore follows the swimmer into a new age group, as the Times tab does.

**Coach-only data.** `skill-insights` carries fault tags and rating notes, and
`achievements` sits next to it. Neither gets a parent twin.
`parentPrivateNotesLeak.integration.test.ts` reads every parent endpoint for a
swimmer and looks for private text, void reasons and the priorities of voided
evaluations included. New parent GET routes belong in that test. Families get
the newest coaching priority only.

## Consequences

- The family's page and the older coach endpoints still take the rating entered
  last as the current one. After a backdated evaluation the two pages can show
  different levels until those move to the same order.
- The family's page uses the same moved-up rule but counts the parts of a start
  one by one, and by entry order, so its number can differ from the coach's.
- History belongs to a skill slug. Splitting a skill gives new slugs with no
  history while the old slug keeps its own. Linking the two needs a migration.
- `evaluation_sessions.screen_slug` has a CHECK constraint, so a new skill group
  needs a migration too.
