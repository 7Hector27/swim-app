// Signed tokens that let an email's "Add to calendar" button serve the
// .ics without the recipient being logged in. The token encodes the exact
// lesson IDs it covers plus an expiry (last lesson start + 24 h), signed
// with HMAC-SHA256 so a forged token can't be decoded into a different
// household's lessons.
//
// Format: `<base64url(payload JSON)>.<base64url(hmac bytes)>`
//   payload = { l: string[], e: number /* epoch ms */ }
//
// The body is base64url — readable by anyone who intercepts the link.
// That's intentional: we only persist what's safe to reveal (lesson ids
// + an expiry). No names, no emails, no household ids. See accounts.md.
//
// The signing key is CALENDAR_TOKEN_SECRET (required on dev/prod, 32+
// chars). Kept separate from CRON_SECRET so a rotation of either
// doesn't invalidate the other. Local dev without a configured key
// falls back to a static dev-only secret — the emails rendered in
// local dev never leave the box, so the fallback can't leak into prod.

import { createHmac, timingSafeEqual } from "node:crypto";
import { getEnv } from "./env";

const LOCAL_DEV_SECRET = "swim-app-local-dev-calendar-token-secret";

export interface CalendarTokenPayload {
  lessonIds: string[];
  expiresAtMs: number;
}

export type VerifyResult =
  | { ok: true; payload: CalendarTokenPayload }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" };

// Convenience for callers that have a `(id, startsAt)` list and want a
// token valid through 24 h past the last lesson. Returns null when the
// list is empty so the caller can store `calendarToken: null` without a
// branch at every site.
export function buildCalendarTokenForLessons(
  lessons: readonly { id: string; startsAt: Date }[],
): string | null {
  if (lessons.length === 0) return null;
  const expiresAtMs =
    Math.max(...lessons.map((lesson) => lesson.startsAt.getTime())) + 24 * 60 * 60 * 1000;
  return createCalendarToken({
    lessonIds: lessons.map((lesson) => lesson.id),
    expiresAtMs,
  });
}

export function createCalendarToken(payload: CalendarTokenPayload): string {
  const bodyJson = JSON.stringify({ l: payload.lessonIds, e: payload.expiresAtMs });
  const bodyB64 = toBase64Url(Buffer.from(bodyJson, "utf8"));
  const sig = sign(bodyB64);
  return `${bodyB64}.${sig}`;
}

export function verifyCalendarToken(token: string, now: Date = new Date()): VerifyResult {
  const dot = token.indexOf(".");
  if (dot <= 0 || dot === token.length - 1) {
    return { ok: false, reason: "malformed" };
  }
  const bodyB64 = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);
  const expectedSig = sign(bodyB64);

  const providedBuf = safeDecodeBase64Url(providedSig);
  const expectedBuf = safeDecodeBase64Url(expectedSig);
  if (!providedBuf || !expectedBuf || providedBuf.length !== expectedBuf.length) {
    return { ok: false, reason: "bad_signature" };
  }
  if (!timingSafeEqual(providedBuf, expectedBuf)) {
    return { ok: false, reason: "bad_signature" };
  }

  const bodyBuf = safeDecodeBase64Url(bodyB64);
  if (!bodyBuf) return { ok: false, reason: "malformed" };

  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyBuf.toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { ok: false, reason: "malformed" };
  }
  const record = parsed as Record<string, unknown>;
  const lessonIds = record.l;
  const expiresAtMs = record.e;
  if (
    !Array.isArray(lessonIds) ||
    lessonIds.some((entry) => typeof entry !== "string") ||
    typeof expiresAtMs !== "number"
  ) {
    return { ok: false, reason: "malformed" };
  }
  if (now.getTime() >= expiresAtMs) {
    return { ok: false, reason: "expired" };
  }
  return {
    ok: true,
    payload: { lessonIds: lessonIds as string[], expiresAtMs },
  };
}

function sign(input: string): string {
  const key = getEnv().calendarTokenSecret ?? LOCAL_DEV_SECRET;
  const mac = createHmac("sha256", key).update(input).digest();
  return toBase64Url(mac);
}

function toBase64Url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function safeDecodeBase64Url(input: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padLen = (4 - (input.length % 4)) % 4;
  const padded = input + "=".repeat(padLen);
  const base64 = padded.replace(/-/g, "+").replace(/_/g, "/");
  try {
    return Buffer.from(base64, "base64");
  } catch {
    return null;
  }
}
