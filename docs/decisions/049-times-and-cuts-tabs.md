# ADR 049: Times and Cuts tabs, read-only cut times

**Status:** accepted
**Date:** 2026-12-30

Replaces section 6 (the editable standards grid) and the "Edit time standards"
link in [ADR 039](039-multi-set-time-standards.md). The tables are unchanged.

## Decision

- **Cut times are read-only.** They come from the published standards, loaded
  with `apps/api/scripts/standardsImport.ts`. The edit, reset and history routes
  and their UI are gone. `standard_cuts_audit` stays in the database, unused, so
  no data is lost and no migration is needed.
- **One cut set for both tabs.** It lives in the URL (`?set=<key>`), so it
  carries over between Times and Cuts. When a set has been published more than
  once, both tabs use the one valid today.
- **Age groups people recognise.** USA Swimming publishes one 10 & under set of
  cuts. The app shows 5-6, 7-8 and 9-10 separately, all using those cuts
  (`packages/shared/src/lib/swimmerAgeGroups.ts`). A swimmer under 5 is in 5-6.
- **Qualifying sets show every age group at once.** Irvine Swim League Champs has
  one time per event, so its columns are age groups, in one table for girls and
  one for boys (a switch on phones). This follows the set's `kind`, not its name.
- **Same rules as the meet pages.** New cuts and PBs on the Times tab use the
  same functions as the meet pages, so the numbers match when the selected set is
  the meet's own set. A first swim is never
  a PB but can earn a new cut.
- **What the range changes.** Only new cuts and "Recent new cuts". "Within 1
  second" is as of today, and PBs are always from the latest meet.
- **Coach-only names.** `GET /coach/times-board` returns full names, exact ages
  and birthdays. It is only mounted under `/coach`.

## Consequences

- Fixing a wrong cut means correcting the source file and importing it again.
- Before this reaches an environment, check `standard_cuts_audit` is empty there.
  Any earlier edit stays in effect and can no longer be reset from the app.
- A swimmer who already has a set's fastest cut in an event leaves "Closest to a
  cut" for that event.
