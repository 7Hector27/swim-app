# ADR 051: Lock a lesson before changing it

**Status:** accepted
**Date:** 2026-12-31

## Decision

Every route or job that changes a lesson's status, time, length or pool locks the row first, through `apps/api/src/lib/lockLesson.ts`.

- **One lesson:** read it, check it, then call `lockUnchangedLesson` inside the transaction. It waits for any other change to finish. If the lesson is no longer what the request read, nothing is written and the answer is `409 lesson_changed`.
- **A set of lessons** (cancel remaining, approve all, decline all, bulk cancel, closures, expiry, account deletion): `lockLessons` locks whatever still matches once the wait is over, and only those are changed.
- **Lock order, everywhere:** home-pools, lesson-day, lesson rows (by id), household-balance.

`lessonChangeRaces.integration.test.ts` fires each pair at the same moment.

Two family rules changed with it:

- A new length or pool needs the same notice as a new time (`bookingMinAdvanceHours`).
- A family can cancel a request but not change it until the coach approves it (`422 lesson_not_approved`).

## Why

- Requests checked a lesson, then updated it by id. A cancel and a move at once left a live lesson that had been refunded. Two length changes at once charged for an hour and left 30 minutes.
- Some paths took the balance lock before the row and others after, so two cancels could block each other and one returned a 500.
- Refusing the second request is safer than merging it: the person decided on a lesson that no longer looks that way.

## Cost

A new route that updates `lessons` without the helper brings the bug back. Sync bookkeeping columns (`calendar_*`, `google_*`) don't need the lock.
