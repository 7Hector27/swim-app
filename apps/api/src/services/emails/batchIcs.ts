// Multi-VEVENT .ics builder for batch emails (ADR 030). Thin wrapper over
// the shared ics builder in ./ics.ts — holds the batch-specific summary /
// location / description derivation and nothing else.
//
// Each VEVENT uses the per-lesson UID so later per-lesson reschedules and
// cancels supersede via SEQUENCE:N on the standard outbox events; nothing
// here uses an RRULE.
//
// The sender applies the send-time filter BEFORE calling this builder, so
// `lessons` here is already narrowed to the subset that still matches the
// payload snapshot. If `lessons` is empty, no attachment is produced.

import {
  buildIcsFromEvents,
  formatLessonSummary,
  formatLocation,
  ICS_UID_DOMAIN,
  type IcsEvent,
} from "./ics";
import { batchLessonLocation, type BatchEmailPayload } from "./batchTypes";

export type BatchIcsMethod = "REQUEST" | "CANCEL";

export interface BatchIcsFilteredLesson {
  lessonId: string;
  startsAtUtc: string;
  durationMinutes: number;
  calendarSequence: number;
}

export interface BuildBatchIcsOptions {
  method: BatchIcsMethod;
  payload: BatchEmailPayload;
  // Lessons that passed the send-time filter — only these produce VEVENTs.
  // The caller provides the already-filtered list.
  lessons: BatchIcsFilteredLesson[];
  now?: Date;
}

export interface BuiltBatchIcs {
  body: string;
  // Count of VEVENTs produced; useful for logging.
  eventCount: number;
  filename: string;
}

export function buildBatchIcs(opts: BuildBatchIcsOptions): BuiltBatchIcs | null {
  const { method, payload, lessons, now } = opts;
  if (lessons.length === 0) return null;
  const summary = formatLessonSummary(payload.swimmerFirstNames);
  const payloadLessonById = new Map(payload.lessons.map((lesson) => [lesson.lessonId, lesson]));
  // The batch's lessons each have their own per-lesson deep link reached
  // from the dashboard; the per-event description here points generically
  // at the dashboard rather than including a specific lesson id (that
  // lives in the UID). Keeps the invite's description identical across
  // every VEVENT in the attachment.
  const description = "View your lessons in Axiom Aquatics.";

  const events: IcsEvent[] = lessons.map((lesson) => ({
    uid: `${lesson.lessonId}@${ICS_UID_DOMAIN}`,
    sequence: lesson.calendarSequence,
    startsAtUtc: lesson.startsAtUtc,
    endsAtUtc: new Date(
      new Date(lesson.startsAtUtc).getTime() + lesson.durationMinutes * 60_000,
    ).toISOString(),
    summary,
    location: formatLocation(
      batchLessonLocation(payload, payloadLessonById.get(lesson.lessonId) ?? {}),
    ),
    description,
  }));

  const built = buildIcsFromEvents({ method, events, ...(now && { now }) });
  if (!built) return null;
  return {
    body: built.body,
    eventCount: built.eventCount,
    filename: method === "REQUEST" ? "lessons.ics" : "lessons-canceled.ics",
  };
}
