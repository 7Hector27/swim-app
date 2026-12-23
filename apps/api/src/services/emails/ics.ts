// RFC 5545 .ics builder. Single source of truth for every surface that
// emits calendar data: the parent on-page download, the email attachment
// (REQUEST/CANCEL), and the signed-token "Add to calendar" link that
// email buttons point at.
//
// One VEVENT per lesson, never an RRULE, so cancelling one lesson in a
// batch does not affect the siblings in the recipient's calendar. UID is
// deterministic per lesson (`<lesson id>@axiomaquatics.io`) so a later
// CANCEL supersedes the earlier REQUEST / PUBLISH when a client merges
// events by UID.
//
// Dates are written in UTC with a 'Z' suffix (DTSTART:YYYYMMDDTHHMMSSZ)
// rather than TZID=America/Los_Angeles. UTC avoids a VTIMEZONE block
// entirely, which keeps the file short and sidesteps VTIMEZONE DST edge
// cases that have broken Outlook renders in the past.
//
// Only confirmed lessons ever land in a body — callers filter the pending
// ones out. A batch with zero confirmed lessons yields `null`.

import type { LessonEmailLocation } from "./types";

export const ICS_UID_DOMAIN = "axiomaquatics.io";
export const ICS_ORGANIZER_EMAIL = "lessons@send.axiomaquatics.io";

export type IcsBuildMethod = "REQUEST" | "CANCEL" | "PUBLISH";

// A single, pre-resolved event. Low-level callers (batch sender, the
// signed-token route) construct these from their own payload shape; the
// LessonEmailPayload convenience below derives one from the outbox row.
export interface IcsEvent {
  uid: string;
  sequence: number;
  startsAtUtc: string;
  endsAtUtc: string;
  summary: string;
  location: string;
  description: string;
}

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

export interface BuildMultiIcsOptions {
  method: IcsBuildMethod;
  events: IcsEvent[];
  now?: Date;
}

export interface BuiltIcs {
  body: string;
  uid: string;
  filename: string;
}

export interface BuiltMultiIcs {
  body: string;
  eventCount: number;
  filename: string;
}

// Convenience: build a single-event body from a lesson-shaped payload.
// Thin wrapper around buildIcsFromEvents.
export function buildIcs(opts: BuildIcsOptions): BuiltIcs {
  const event = lessonInputToEvent(opts.payload, opts.sequence);
  const body = assembleCalendar({
    method: opts.method,
    events: [event],
    now: opts.now ?? new Date(),
  });
  return {
    body,
    uid: event.uid,
    filename: filenameFor(opts.method, false),
  };
}

// Multi-event body. Returns null for an empty event list so callers can
// use the result to decide whether to attach at all.
export function buildIcsFromEvents(opts: BuildMultiIcsOptions): BuiltMultiIcs | null {
  if (opts.events.length === 0) return null;
  const body = assembleCalendar({
    method: opts.method,
    events: opts.events,
    now: opts.now ?? new Date(),
  });
  return {
    body,
    eventCount: opts.events.length,
    filename: filenameFor(opts.method, true),
  };
}

export function lessonInputToEvent(payload: IcsLessonInput, sequence: number): IcsEvent {
  return {
    uid: `${payload.lessonId}@${ICS_UID_DOMAIN}`,
    sequence,
    startsAtUtc: payload.startsAtUtc,
    endsAtUtc: payload.endsAtUtc,
    summary: formatLessonSummary(payload.swimmerFirstNames),
    location: formatLocation(payload.location),
    description: `View in Axiom Aquatics: ${payload.deepLink}`,
  };
}

// Builds a LOCATION value from a LessonEmailLocation, handling the
// stub-pool carve-out (empty address → render just the name) that the
// old single + batch builders both carried. Exported so the batch sender
// can reuse it when constructing its IcsEvent[].
export function formatLocation(location: LessonEmailLocation): string {
  if (!location.address) return location.name;
  return `${location.name}, ${location.address}, ${location.city}, ${location.state} ${location.zip}`;
}

// Unified lesson summary used across the parent email .ics builders and the
// on-page "Add to calendar" download. Shared so a UID shared between the
// email-attached .ics and the download never shows two different SUMMARY
// values after a calendar client merges them. Coach's Google Calendar sync
// uses its own buildSummary() per ADR 027 — see googleCalendarSync.ts.
export function formatLessonSummary(names: readonly string[]): string {
  const base = "Swim lesson with Coach Jason";
  const cleaned = names.map((name) => name.trim()).filter((name) => name.length > 0);
  if (cleaned.length === 0) return base;
  return `${base} (${cleaned.join(", ")})`;
}

// ── Internals ────────────────────────────────────────────────────────────

interface AssembleOptions {
  method: IcsBuildMethod;
  events: IcsEvent[];
  now: Date;
}

function assembleCalendar(opts: AssembleOptions): string {
  const { method, events, now } = opts;
  const dtstamp = formatUtc(now);
  const status = method === "CANCEL" ? "CANCELLED" : "CONFIRMED";
  const organizer = `ORGANIZER;CN=Axiom Aquatics:MAILTO:${ICS_ORGANIZER_EMAIL}`;

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Axiom Aquatics//Booking//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
  ];
  for (const event of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.uid}`,
      `SEQUENCE:${event.sequence}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART:${formatUtc(new Date(event.startsAtUtc))}`,
      `DTEND:${formatUtc(new Date(event.endsAtUtc))}`,
      `SUMMARY:${escapeIcs(event.summary)}`,
      `LOCATION:${escapeIcs(event.location)}`,
      `DESCRIPTION:${escapeIcs(event.description)}`,
      `STATUS:${status}`,
      organizer,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");

  return lines.map(foldLine).join("\r\n") + "\r\n";
}

// RFC 5545 §3.1 "content line" folding. Lines longer than 75 octets
// (UTF-8 bytes, not characters) are split on an octet boundary and the
// continuation starts with a single leading space. We fold on exact byte
// counts so a multi-byte character cannot be split across the boundary.
export function foldLine(line: string): string {
  const MAX = 75;
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= MAX) return line;

  const pieces: string[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const remaining = bytes.length - offset;
    // After the first piece every continuation is " " + MAX-1 content
    // bytes, so the on-wire line is exactly MAX octets including the
    // leading space.
    const take = pieces.length === 0 ? Math.min(MAX, remaining) : Math.min(MAX - 1, remaining);
    // Walk back to a UTF-8 code-point boundary: a continuation byte has
    // 10xxxxxx (0x80-0xBF). Never slice mid-character.
    let end = offset + take;
    while (end > offset && end < bytes.length && (bytes[end]! & 0xc0) === 0x80) {
      end--;
    }
    const slice = bytes.subarray(offset, end).toString("utf8");
    pieces.push(pieces.length === 0 ? slice : ` ${slice}`);
    offset = end;
  }
  return pieces.join("\r\n");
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

function filenameFor(method: IcsBuildMethod, multi: boolean): string {
  if (method === "CANCEL") return multi ? "lessons-canceled.ics" : "cancel.ics";
  if (method === "PUBLISH") return multi ? "lessons.ics" : "lesson.ics";
  return multi ? "lessons.ics" : "invite.ics";
}
