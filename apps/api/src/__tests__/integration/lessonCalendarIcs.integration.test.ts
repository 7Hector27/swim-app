import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { eq } from "drizzle-orm";
import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  createTestUserInHousehold,
  pickActiveSharedLocationIds,
  type TestUser,
} from "./helpers";
import { lessonSwimmers, lessons, swimmers } from "../../db/schema";

const app = createApp(pino({ level: "silent" }));

let owner: TestUser;
let viewer: TestUser;
let outsider: TestUser;
let locationId: string;
let swimmerId: string;
let lessonId: string;

beforeAll(async () => {
  owner = await createTestUser("ics-owner");
  viewer = await createTestUserInHousehold("ics-viewer", owner.householdId, "viewer");
  outsider = await createTestUser("ics-outsider");

  locationId = (await pickActiveSharedLocationIds(1))[0]!;

  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "Maya",
      lastName: "Rivera",
      birthDate: "2015-06-01",
      sex: "female",
      isPublic: false,
      householdId: owner.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmerRows[0]!.id;

  // Future slot, fixed instant so DTSTART assertions are deterministic.
  const startsAt = new Date("2027-04-12T17:30:00.000Z");
  const expiresAt = new Date(startsAt.getTime() - 16 * 60 * 60 * 1000);
  const lessonRows = await adminDb()
    .insert(lessons)
    .values({
      householdId: owner.householdId,
      locationId,
      startsAt,
      durationMinutes: 30,
      type: "private",
      status: "approved",
      requestedBy: owner.userId,
      expiresAt,
      // Non-zero to confirm the endpoint forwards the current sequence.
      calendarSequence: 2,
    })
    .returning({ id: lessons.id });
  lessonId = lessonRows[0]!.id;

  await adminDb().insert(lessonSwimmers).values({ lessonId, swimmerId });
});

afterAll(async () => {
  if (lessonId) {
    await adminDb().delete(lessonSwimmers).where(eq(lessonSwimmers.lessonId, lessonId));
    await adminDb().delete(lessons).where(eq(lessons.id, lessonId));
  }
  if (swimmerId) {
    await adminDb().delete(swimmers).where(eq(swimmers.id, swimmerId));
  }
  if (outsider) await outsider.cleanup();
  if (viewer) await viewer.cleanup();
  if (owner) await owner.cleanup();
  await closeAdminDb();
});

describe("GET /lessons/:id/calendar.ics", () => {
  it("owner gets 200 with a text/calendar PUBLISH body carrying the lesson's SEQUENCE and swimmer first name", async () => {
    const res = await request(app)
      .get(`/lessons/${lessonId}/calendar.ics`)
      .set("Authorization", `Bearer ${owner.accessToken}`);

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/calendar");
    // `inline` so iPhone Safari pops the "Add All" sheet instead of a
    // download prompt. Filename is a stable "lessons.ics" rather than
    // the builder's method-derived name.
    expect(res.headers["content-disposition"]).toContain('inline; filename="lessons.ics"');
    expect(res.headers["cache-control"]).toBe("private, no-store");

    const body = res.text;
    // PUBLISH (not REQUEST) so Apple / Outlook add the event directly
    // instead of showing an invitation prompt. UID + SEQUENCE still match
    // the email .ics so a later reschedule or cancel merges in place.
    expect(body).toContain("METHOD:PUBLISH");
    expect(body).toContain("STATUS:CONFIRMED");
    expect(body).toContain(`UID:${lessonId}@axiomaquatics.io`);
    expect(body).toContain("SEQUENCE:2");
    expect(body).toContain("SUMMARY:Swim lesson with Coach Jason (Maya)");
    expect(body).toContain("DTSTART:20270412T173000Z");
    expect(body).toContain("DTEND:20270412T180000Z");
    // Unfold per RFC 5545 §3.1 before matching the DESCRIPTION URL —
    // long lines are split onto continuations with a leading-space
    // marker, and every calendar client unfolds before parsing.
    const unfolded = body.replace(/\r\n /g, "");
    expect(unfolded).toContain(`/dashboard/lessons/${lessonId}`);
    expect(body).toMatch(/LOCATION:.+/);
    // RFC 5545 CRLF termination.
    expect(body.endsWith("\r\n")).toBe(true);
  });

  it("viewer in the same household also gets 200 (view-only role still sees the family's lesson)", async () => {
    const res = await request(app)
      .get(`/lessons/${lessonId}/calendar.ics`)
      .set("Authorization", `Bearer ${viewer.accessToken}`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/calendar");
    expect(res.text).toContain(`UID:${lessonId}@axiomaquatics.io`);
  });

  it("parent in a different household gets 404 (no cross-household leak)", async () => {
    const res = await request(app)
      .get(`/lessons/${lessonId}/calendar.ics`)
      .set("Authorization", `Bearer ${outsider.accessToken}`);
    expect(res.status).toBe(404);
  });

  it.each(["pending", "declined", "canceled", "expired"] as const)(
    "a %s lesson has no calendar file: it is not confirmed",
    async (status) => {
      await adminDb().update(lessons).set({ status }).where(eq(lessons.id, lessonId));
      const res = await request(app)
        .get(`/lessons/${lessonId}/calendar.ics`)
        .set("Authorization", `Bearer ${owner.accessToken}`);
      await adminDb().update(lessons).set({ status: "approved" }).where(eq(lessons.id, lessonId));
      expect(res.status).toBe(409);
      expect(res.body.error).toBe("lesson_not_confirmed");
    },
  );

  it("unknown lesson id returns 404", async () => {
    const res = await request(app)
      .get(`/lessons/00000000-0000-0000-0000-000000000000/calendar.ics`)
      .set("Authorization", `Bearer ${owner.accessToken}`);
    expect(res.status).toBe(404);
  });

  it("missing auth is rejected", async () => {
    const res = await request(app).get(`/lessons/${lessonId}/calendar.ics`);
    expect([401, 403]).toContain(res.status);
  });
});
