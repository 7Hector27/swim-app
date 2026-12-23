// RFC 5545 .ics builder for parent booking invites. Minimal by design — the
// invite only carries fields that Google Calendar, Apple Calendar, and
// Outlook actually render. See docs/plans/parent-booking-emails.md.
//
// Dates are written in UTC with a 'Z' suffix (DTSTART:YYYYMMDDTHHMMSSZ)
// rather than TZID=America/Los_Angeles. UTC avoids a VTIMEZONE block
// entirely, which keeps the file short and sidesteps VTIMEZONE DST edge
// cases that have broken Outlook renders in the past.
//
// UID is deterministic per lesson (`<lesson id>@axiomaquatics.io`) so a
// later CANCEL supersedes the earlier REQUEST in the user's calendar.
// SEQUENCE is the snapshot taken at outbox-write time and starts at 0.

import type { LessonEmailLocation } from "./types";

export const ICS_UID_DOMAIN = "axiomaquatics.io";
export const ICS_ORGANIZER_EMAIL = "lessons@send.axiomaquatics.io";

// Methods buildIcs understands. REQUEST / CANCEL ship over email and are
// stored on the outbox row as `IcsMethod` from ./types; PUBLISH is used
// only by the parent on-page "Add to calendar" download so Apple / Outlook
// add it directly instead of treating it as an invitation that still
// needs a reply. Same UID + SEQUENCE across methods keeps the three
// surfaces merged into one event in the user's calendar.
export type IcsBuildMethod = "REQUEST" | "CANCEL" | "PUBLISH";

// Narrow input for buildIcs. The outbox sender passes a full
// LessonEmailPayload (which structurally satisfies this), and the parent
// on-page download constructs exactly these fields from the live lesson
// row — no need to fabricate the render-only fields LessonEmailPayload
// carries for template rendering.
export interface IcsLessonInput {
  lessonId: string;
  startsAtUtc: string;
  endsAtUtc: string;
  swimmerFirstNames: string[];
  location: LessonEmailLocation;
  deepLink: string;
}

export interface BuildIcsOptions {
  method: IcsBuildMethod;
  sequence: number;
  payload: IcsLessonInput;
  now?: Date;
}

export interface BuiltIcs {
  // The RFC 5545 body. CRLF line endings per spec.
  body: string;
  // The .ics UID. Exposed for logging / tests.
  uid: string;
  // Attachment filename. invite.ics for REQUEST, cancel.ics for CANCEL.
  filename: string;
}

export function buildIcs(opts: BuildIcsOptions): BuiltIcs {
  const { method, sequence, payload } = opts;
  const now = opts.now ?? new Date();
  const uid = `${payload.lessonId}@${ICS_UID_DOMAIN}`;
  const summary = formatLessonSummary(payload.swimmerFirstNames);
  const location = formatLocation(payload);
  const description = `View in Axiom Aquatics: ${payload.deepLink}`;
  const status = method === "CANCEL" ? "CANCELLED" : "CONFIRMED";
  const dtstamp = formatUtc(now);
  const dtstart = formatUtc(new Date(payload.startsAtUtc));
  const dtend = formatUtc(new Date(payload.endsAtUtc));

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Axiom Aquatics//Booking//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `SEQUENCE:${sequence}`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART:${dtstart}`,
    `DTEND:${dtend}`,
    `SUMMARY:${escapeIcs(summary)}`,
    `LOCATION:${escapeIcs(location)}`,
    `DESCRIPTION:${escapeIcs(description)}`,
    `STATUS:${status}`,
    `ORGANIZER;CN=Axiom Aquatics:MAILTO:${ICS_ORGANIZER_EMAIL}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  const filename =
    method === "CANCEL" ? "cancel.ics" : method === "PUBLISH" ? "lesson.ics" : "invite.ics";

  return {
    body: lines.join("\r\n") + "\r\n",
    uid,
    filename,
  };
}

// RFC 5545 TEXT escape: backslash, newline, comma, semicolon. No colons —
// those are field separators but legal inside values.
function escapeIcs(input: string): string {
  return input
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function formatUtc(date: Date): string {
  const year = date.getUTCFullYear().toString().padStart(4, "0");
  const month = (date.getUTCMonth() + 1).toString().padStart(2, "0");
  const day = date.getUTCDate().toString().padStart(2, "0");
  const hour = date.getUTCHours().toString().padStart(2, "0");
  const minute = date.getUTCMinutes().toString().padStart(2, "0");
  const second = date.getUTCSeconds().toString().padStart(2, "0");
  return `${year}${month}${day}T${hour}${minute}${second}Z`;
}

// Unified lesson summary used across the parent email .ics builders and the
// on-page "Add to calendar" download. Shared so a UID shared between the
// email-attached .ics and the download never shows two different SUMMARY
// values after a calendar client merges them. Coach's Google Calendar sync
// uses its own buildSummary() per ADR 027 — see googleCalendarSync.ts.
//
// Empty / whitespace names are filtered before the paren list is composed
// so the title never renders a trailing "()". Swimmers with legitimate
// first names always clear the trim; the guard only kicks in if the
// outbox payload (or a bad test fixture) handed us a blank.
export function formatLessonSummary(names: readonly string[]): string {
  const base = "Swim lesson with Coach Jason";
  const cleaned = names.map((name) => name.trim()).filter((name) => name.length > 0);
  if (cleaned.length === 0) return base;
  return `${base} (${cleaned.join(", ")})`;
}

function formatLocation(payload: IcsLessonInput): string {
  const { location } = payload;
  // docs/plans/pool-delete.md: a deleted home pool is retained as a
  // scrubbed stub (address + city + state + zip emptied, name kept).
  // Render just the name for the calendar LOCATION field so the stub
  // doesn't surface an empty "Pool, , , CA " line in an attendee's
  // calendar app. Empty address is the whole signal we need.
  if (!location.address) return location.name;
  return `${location.name}, ${location.address}, ${location.city}, ${location.state} ${location.zip}`;
}
