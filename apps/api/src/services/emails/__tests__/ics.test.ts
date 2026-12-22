// .ics builder unit tests. Covers the body contract that calendar
// clients depend on: UID stability across REQUEST/CANCEL, SEQUENCE
// propagation (first REQUEST ships 0), METHOD + STATUS pairing, UTC
// DTSTART/DTEND with Z suffix (no VTIMEZONE needed), SUMMARY format.

import { describe, expect, it } from "vitest";
import { buildIcs, ICS_UID_DOMAIN } from "../ics";
import type { LessonEmailPayload } from "../types";

const basePayload: LessonEmailPayload = {
  lessonId: "11111111-2222-3333-4444-555555555555",
  startsAtUtc: "2026-11-01T17:30:00.000Z",
  endsAtUtc: "2026-11-01T18:00:00.000Z",
  durationMinutes: 30,
  startsAtLocalDisplay: "Sat, Nov 1, 2026 at 10:30 AM",
  endsAtLocalDisplay: "Sat, Nov 1, 2026 at 11:00 AM",
  swimmerFirstNames: ["Alex"],
  location: {
    id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    name: "Northwood Pool",
    address: "123 Example St",
    city: "Irvine",
    state: "CA",
    zip: "92602",
    isHomePool: false,
  },
  deepLink: "https://app.example.com/dashboard/lessons/11111111-2222-3333-4444-555555555555",
  actorRole: "parent",
  previousStartsAtUtc: null,
  previousStartsAtLocalDisplay: null,
  declineReason: null,
  expiresAtLocalDisplay: null,
  expiryHoursBeforeStart: null,
  coachFirstName: "Jason",
  initiatedBy: null,
  refundAmountCents: null,
  newBalanceCents: null,
  movedForClosure: null,
};

const fixedNow = new Date("2026-10-20T15:00:00.000Z");

describe("buildIcs — REQUEST", () => {
  const built = buildIcs({ method: "REQUEST", sequence: 0, payload: basePayload, now: fixedNow });
  const body = built.body;

  it("sets METHOD:REQUEST and STATUS:CONFIRMED", () => {
    expect(body).toContain("METHOD:REQUEST");
    expect(body).toContain("STATUS:CONFIRMED");
  });

  it("uses a deterministic UID keyed on the lesson id", () => {
    expect(built.uid).toBe(`${basePayload.lessonId}@${ICS_UID_DOMAIN}`);
    expect(body).toContain(`UID:${built.uid}`);
  });

  it("sets SEQUENCE from the input (first invite ships 0)", () => {
    expect(body).toContain("SEQUENCE:0");
  });

  it("writes DTSTART/DTEND in UTC with the Z suffix and no VTIMEZONE block", () => {
    expect(body).toContain("DTSTART:20261101T173000Z");
    expect(body).toContain("DTEND:20261101T180000Z");
    expect(body).not.toContain("BEGIN:VTIMEZONE");
    expect(body).not.toContain("TZID=");
  });

  it("writes DTSTAMP in UTC from the injected now", () => {
    expect(body).toContain("DTSTAMP:20261020T150000Z");
  });

  it("SUMMARY matches 'Swim lesson with Coach Jason (<first names>)' exactly", () => {
    expect(body).toContain("SUMMARY:Swim lesson with Coach Jason (Alex)");
  });

  it("filename is invite.ics", () => {
    expect(built.filename).toBe("invite.ics");
  });

  it("body is CRLF-terminated per RFC 5545", () => {
    expect(body.endsWith("\r\n")).toBe(true);
    expect(body.split("\r\n").length).toBeGreaterThan(5);
  });
});

describe("buildIcs — CANCEL", () => {
  const built = buildIcs({ method: "CANCEL", sequence: 2, payload: basePayload, now: fixedNow });
  const body = built.body;

  it("sets METHOD:CANCEL and STATUS:CANCELLED", () => {
    expect(body).toContain("METHOD:CANCEL");
    expect(body).toContain("STATUS:CANCELLED");
  });

  it("preserves the same UID as the earlier REQUEST", () => {
    expect(built.uid).toBe(`${basePayload.lessonId}@${ICS_UID_DOMAIN}`);
  });

  it("carries the strictly-higher SEQUENCE", () => {
    expect(body).toContain("SEQUENCE:2");
  });

  it("filename is cancel.ics", () => {
    expect(built.filename).toBe("cancel.ics");
  });
});

describe("buildIcs — SUMMARY with multiple swimmers", () => {
  it("joins two swimmers with a comma inside the parenthesised name list", () => {
    const { body } = buildIcs({
      method: "REQUEST",
      sequence: 0,
      payload: { ...basePayload, swimmerFirstNames: ["Alex", "Mia"] },
      now: fixedNow,
    });
    // Commas inside TEXT values are escaped per RFC 5545.
    expect(body).toContain("SUMMARY:Swim lesson with Coach Jason (Alex\\, Mia)");
  });

  it("joins three swimmers with commas inside the name list", () => {
    const { body } = buildIcs({
      method: "REQUEST",
      sequence: 0,
      payload: { ...basePayload, swimmerFirstNames: ["Alex", "Mia", "Sam"] },
      now: fixedNow,
    });
    expect(body).toContain("SUMMARY:Swim lesson with Coach Jason (Alex\\, Mia\\, Sam)");
  });

  it("drops the parenthesised list when no swimmer names are present", () => {
    const { body } = buildIcs({
      method: "REQUEST",
      sequence: 0,
      payload: { ...basePayload, swimmerFirstNames: [] },
      now: fixedNow,
    });
    expect(body).toContain("SUMMARY:Swim lesson with Coach Jason\r\n");
  });

  it("never renders empty parens when every name is blank or whitespace", () => {
    const { body } = buildIcs({
      method: "REQUEST",
      sequence: 0,
      payload: { ...basePayload, swimmerFirstNames: ["", "   "] },
      now: fixedNow,
    });
    expect(body).toContain("SUMMARY:Swim lesson with Coach Jason\r\n");
    expect(body).not.toContain("()");
  });

  it("skips blank entries but keeps real names in the paren list", () => {
    const { body } = buildIcs({
      method: "REQUEST",
      sequence: 0,
      payload: { ...basePayload, swimmerFirstNames: ["", " Maya ", "  "] },
      now: fixedNow,
    });
    expect(body).toContain("SUMMARY:Swim lesson with Coach Jason (Maya)");
  });
});

describe("buildIcs — PUBLISH (on-page download)", () => {
  const built = buildIcs({ method: "PUBLISH", sequence: 3, payload: basePayload, now: fixedNow });
  const body = built.body;

  it("sets METHOD:PUBLISH and STATUS:CONFIRMED", () => {
    expect(body).toContain("METHOD:PUBLISH");
    expect(body).toContain("STATUS:CONFIRMED");
  });

  it("preserves the deterministic UID so Apple/Outlook merge it with the email event", () => {
    expect(built.uid).toBe(`${basePayload.lessonId}@${ICS_UID_DOMAIN}`);
    expect(body).toContain(`UID:${built.uid}`);
  });

  it("carries the current calendar sequence from the input", () => {
    expect(body).toContain("SEQUENCE:3");
  });

  it("filename is lesson.ics", () => {
    expect(built.filename).toBe("lesson.ics");
  });
});

describe("buildIcs — escaping", () => {
  it("escapes commas and semicolons in LOCATION values", () => {
    const { body } = buildIcs({
      method: "REQUEST",
      sequence: 0,
      payload: {
        ...basePayload,
        location: { ...basePayload.location, address: "123 Example St; Apt 2, Rear" },
      },
      now: fixedNow,
    });
    expect(body).toContain("LOCATION:");
    expect(body).toContain("123 Example St\\; Apt 2\\, Rear");
  });
});
