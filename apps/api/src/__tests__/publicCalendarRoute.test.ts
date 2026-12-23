// Unit tests for the unauthenticated /calendar/:token.ics route. Only the
// invalid / expired branches run without a DB; the valid-token happy path
// lives in the integration suite where real lessons exist to look up.

import { describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { createApp } from "../app";
import { createCalendarToken } from "../lib/calendarToken";

const app = createApp(pino({ level: "silent" }));

describe("GET /calendar/:token.ics", () => {
  it("returns 404 for a malformed token (not two base64url segments)", async () => {
    const response = await request(app).get("/calendar/not-a-token.ics");
    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).toMatch(/text\/plain/);
  });

  it("returns 404 when the signature does not verify", async () => {
    const valid = createCalendarToken({
      lessonIds: ["00000000-0000-0000-0000-000000000001"],
      expiresAtMs: Date.now() + 60_000,
    });
    const [body] = valid.split(".");
    const forged = `${body}.deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef`;
    const response = await request(app).get(`/calendar/${forged}.ics`);
    expect(response.status).toBe(404);
  });

  it("returns 404 for an expired token", async () => {
    const token = createCalendarToken({
      lessonIds: ["00000000-0000-0000-0000-000000000001"],
      expiresAtMs: Date.now() - 60_000,
    });
    const response = await request(app).get(`/calendar/${token}.ics`);
    expect(response.status).toBe(404);
  });

  it("returns 404 (not 401 or 403) so unauthenticated probing leaks nothing", async () => {
    // No Authorization header — the route must never challenge, redirect,
    // or respond with a body that hints at auth state.
    const response = await request(app).get("/calendar/garbage.ics");
    expect(response.status).toBe(404);
    expect(response.headers["www-authenticate"]).toBeUndefined();
  });

  it("every response is private, no-store so shared proxies cannot cache signed-token bodies", async () => {
    const response = await request(app).get("/calendar/garbage.ics");
    // 404 still carries no-store. The valid-token branch sets the same
    // header; that case is pinned in the integration suite where real
    // lessons exist to look up.
    expect(response.headers["cache-control"]).toBe("private, no-store");
  });
});
