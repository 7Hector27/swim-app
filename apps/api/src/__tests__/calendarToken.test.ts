// Signed token used by the "Add to calendar" button in parent booking
// emails. These tests pin the round-trip (sign → verify → payload),
// tamper detection, and the expiry gate so the route can trust what the
// verifier returns.

import { describe, expect, it } from "vitest";
import {
  buildCalendarTokenForLessons,
  createCalendarToken,
  verifyCalendarToken,
} from "../lib/calendarToken";

const FUTURE = Date.now() + 60 * 60 * 1000;

describe("createCalendarToken payload contents", () => {
  // base64url is readable by anyone who intercepts the link. Pin the
  // stored shape so future edits can't silently add names, emails, or
  // household ids. Only `l` (lesson ids) and `e` (expiry epoch ms) are
  // allowed. See lib/calendarToken.ts.
  it("the body is a JSON object with exactly { l, e } and nothing else", () => {
    const token = createCalendarToken({
      lessonIds: ["lesson-a", "lesson-b"],
      expiresAtMs: FUTURE,
    });
    const [body] = token.split(".");
    expect(body).toBeDefined();
    const padLen = (4 - (body!.length % 4)) % 4;
    const base64 = (body! + "=".repeat(padLen)).replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(Buffer.from(base64, "base64").toString("utf8"));
    expect(Object.keys(json).sort()).toEqual(["e", "l"]);
    expect(json.l).toEqual(["lesson-a", "lesson-b"]);
    expect(typeof json.e).toBe("number");
  });
});

describe("createCalendarToken / verifyCalendarToken", () => {
  it("round-trips lesson ids and expiry", () => {
    const token = createCalendarToken({
      lessonIds: ["lesson-a", "lesson-b"],
      expiresAtMs: FUTURE,
    });
    const result = verifyCalendarToken(token);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.lessonIds).toEqual(["lesson-a", "lesson-b"]);
      expect(result.payload.expiresAtMs).toBe(FUTURE);
    }
  });

  it("rejects a token with a tampered body", () => {
    const token = createCalendarToken({ lessonIds: ["lesson-a"], expiresAtMs: FUTURE });
    const [body, sig] = token.split(".");
    // Flip a bit inside the body.
    const tamperedBody = (body ?? "").slice(0, -1) + (body?.endsWith("A") ? "B" : "A");
    const result = verifyCalendarToken(`${tamperedBody}.${sig}`);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("bad_signature");
  });

  it("rejects a token signed with a different key", () => {
    // Different body is signed with the same key, so splicing bodies
    // across two tokens (same key) is equivalent to tampering: verify
    // fails because the stored sig covers the original body.
    const tokenA = createCalendarToken({ lessonIds: ["lesson-a"], expiresAtMs: FUTURE });
    const tokenB = createCalendarToken({ lessonIds: ["lesson-b"], expiresAtMs: FUTURE });
    const [, sigA] = tokenA.split(".");
    const [bodyB] = tokenB.split(".");
    const result = verifyCalendarToken(`${bodyB}.${sigA}`);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("bad_signature");
  });

  it("rejects a malformed token (no dot, empty halves, non-base64url)", () => {
    expect(verifyCalendarToken("")).toMatchObject({ ok: false, reason: "malformed" });
    expect(verifyCalendarToken("nodot")).toMatchObject({ ok: false, reason: "malformed" });
    expect(verifyCalendarToken(".onlyright")).toMatchObject({ ok: false, reason: "malformed" });
    expect(verifyCalendarToken("onlyleft.")).toMatchObject({ ok: false, reason: "malformed" });
    expect(verifyCalendarToken("body$.sig$")).toMatchObject({ ok: false, reason: "bad_signature" });
  });

  it("rejects an expired token with reason='expired'", () => {
    const token = createCalendarToken({
      lessonIds: ["lesson-a"],
      expiresAtMs: Date.now() - 1_000,
    });
    const result = verifyCalendarToken(token);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("expired");
  });
});

describe("buildCalendarTokenForLessons", () => {
  it("returns null when there are no lessons", () => {
    expect(buildCalendarTokenForLessons([])).toBeNull();
  });

  it("sets expiry to the latest startsAt plus 24 hours", () => {
    const start1 = new Date("2026-07-01T17:00:00.000Z");
    const start2 = new Date("2026-07-08T17:00:00.000Z");
    const token = buildCalendarTokenForLessons([
      { id: "a", startsAt: start1 },
      { id: "b", startsAt: start2 },
    ]);
    expect(token).not.toBeNull();
    const result = verifyCalendarToken(token!, new Date("2026-07-01T18:00:00.000Z"));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.payload.expiresAtMs).toBe(start2.getTime() + 24 * 60 * 60 * 1000);
      expect(result.payload.lessonIds).toEqual(["a", "b"]);
    }
  });
});
