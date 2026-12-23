// Multi-VEVENT .ics builder for the coach bulk-cancel email (ADR 033). One
// METHOD:CANCEL VCALENDAR carries one VEVENT per invited cancelled lesson,
// keyed by the per-lesson UID so the parent's calendar app removes the
// original entry. Pending-only cancellations are not represented here (no
// prior invite ever shipped); the template still lists them in the body.
//
// Thin wrapper over the shared ics builder in ./ics.ts.
//
// The caller filters `cancelledLessons` to the subset that still matches the
// payload snapshot before passing them in — same send-time filter idea as
// the batch sender's wasInvited check. If the filtered list is empty, no
// attachment is produced.

import {
  buildIcsFromEvents,
  formatLessonSummary,
  ICS_UID_DOMAIN,
  type IcsEvent,
} from "./ics";
import type { BulkCancelEmailCancelledLesson } from "./bulkCancelTypes";

export interface BulkCancelIcsFilteredLesson {
  lessonId: string;
  startsAtUtc: string;
  durationMinutes: number;
  swimmerFirstNames: string[];
  locationName: string;
  locationAddress: string;
  locationCity: string;
  locationState: string;
  locationZip: string;
  // True when the lesson's location is a specific family's home pool.
  // Threaded through from BulkCancelEmailCancelledLesson.location so a
  // future redaction (matching ADR 027's Google Calendar carve-out, pending
  // the kids'-data legal review flagged in docs/accounts.md) can branch
  // inside this builder without re-plumbing the shape. The current builder
  // emits the full address regardless; the family only ever receives their
  // own home-pool address, which `types.ts` documents as safe in emails.
  isHomePool: boolean;
  calendarSequence: number;
}

export interface BuildBulkCancelIcsOptions {
  lessons: BulkCancelIcsFilteredLesson[];
  now?: Date;
}

export interface BuiltBulkCancelIcs {
  body: string;
  eventCount: number;
  filename: string;
}

export function buildBulkCancelIcs(opts: BuildBulkCancelIcsOptions): BuiltBulkCancelIcs | null {
  if (opts.lessons.length === 0) return null;

  const events: IcsEvent[] = opts.lessons.map((lesson) => {
    const start = new Date(lesson.startsAtUtc);
    const end = new Date(start.getTime() + lesson.durationMinutes * 60_000);
    // docs/plans/pool-delete.md: a stub pool (deleted but kept for
    // history) carries an empty address, so fall back to the pool name
    // alone rather than render "Pool, , , CA ".
    const location = lesson.locationAddress
      ? `${lesson.locationName}, ${lesson.locationAddress}, ${lesson.locationCity}, ${lesson.locationState} ${lesson.locationZip}`
      : lesson.locationName;
    return {
      uid: `${lesson.lessonId}@${ICS_UID_DOMAIN}`,
      sequence: lesson.calendarSequence,
      startsAtUtc: start.toISOString(),
      endsAtUtc: end.toISOString(),
      summary: formatLessonSummary(lesson.swimmerFirstNames),
      location,
      description: "View your lessons in Axiom Aquatics.",
    };
  });

  const built = buildIcsFromEvents({ method: "CANCEL", events, ...(opts.now && { now: opts.now }) });
  if (!built) return null;
  return {
    body: built.body,
    eventCount: built.eventCount,
    filename: "lessons-canceled.ics",
  };
}

// Type guard for the sender's filter step: payload lessons expose everything
// needed to build an ICS VEVENT, but the filter is applied against live
// lesson state. Converting the payload entry to the filtered shape is a
// small projection the caller does once per kept lesson.
export function cancelledLessonToIcsFiltered(
  lesson: BulkCancelEmailCancelledLesson,
): BulkCancelIcsFilteredLesson {
  return {
    lessonId: lesson.lessonId,
    startsAtUtc: lesson.startsAtUtc,
    durationMinutes: lesson.durationMinutes,
    swimmerFirstNames: lesson.swimmerFirstNames,
    locationName: lesson.location.name,
    locationAddress: lesson.location.address,
    locationCity: lesson.location.city,
    locationState: lesson.location.state,
    locationZip: lesson.location.zip,
    isHomePool: lesson.location.isHomePool,
    calendarSequence: lesson.calendarSequence,
  };
}
