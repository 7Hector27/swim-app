// A parent who guesses or edits an ID in the address gets a plain 404 and
// none of the other family's data.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { sql } from "drizzle-orm";

import { createApp } from "../../app";
import { lessons, swimmers } from "../../db/schema";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  hardDeleteSwimmer,
  pickActiveSharedLocationIds,
  type TestUser,
} from "./helpers";

const app = createApp(pino({ level: "silent" }));

let owner: TestUser;
let stranger: TestUser;
let swimmerId: string;
let lessonId: string;

beforeAll(async () => {
  [owner, stranger] = await Promise.all([
    createTestUser("guessed-owner"),
    createTestUser("guessed-stranger"),
  ]);
  const [locationId] = await pickActiveSharedLocationIds(1);
  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values({
      householdId: owner.householdId,
      firstName: "Private",
      lastName: "Swimmer",
      birthDate: "2015-01-01",
      sex: "female",
      isPublic: false,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmerRows[0]!.id;
  const lessonRows = await adminDb()
    .insert(lessons)
    .values({
      householdId: owner.householdId,
      locationId: locationId!,
      startsAt: new Date("2031-06-02T17:00:00Z"),
      durationMinutes: 30,
      type: "private",
      status: "approved",
      requestedBy: owner.userId,
      expiresAt: new Date("2031-06-01T17:00:00Z"),
    })
    .returning({ id: lessons.id });
  lessonId = lessonRows[0]!.id;
});

afterAll(async () => {
  await adminDb().execute(sql`delete from lessons where id = ${lessonId}`);
  await hardDeleteSwimmer(swimmerId);
  await Promise.all([owner.cleanup(), stranger.cleanup()]);
  await closeAdminDb();
});

function get(path: string, user: TestUser) {
  return request(app).get(path).set("Authorization", `Bearer ${user.accessToken}`);
}

describe("guessed IDs", () => {
  it("lets the family see its own swimmer and lesson", async () => {
    expect((await get(`/swimmers/${swimmerId}`, owner)).status).toBe(200);
    expect((await get(`/lessons/${lessonId}`, owner)).status).toBe(200);
  });

  it.each(["", "/progress", "/score-history", "/golf-score", "/personal-bests", "/times-view"])(
    "answers 404 for another family's swimmer%s",
    async (suffix) => {
      const res = await get(`/swimmers/${swimmerId}${suffix}`, stranger);
      expect(res.status).toBe(404);
      expect(JSON.stringify(res.body)).not.toContain("Private");
    },
  );

  it.each(["", "/calendar.ics"])("answers 404 for another family's lesson%s", async (suffix) => {
    const res = await get(`/lessons/${lessonId}${suffix}`, stranger);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Lesson not found" });
  });

  it("does not fail on an ID that is not a real one", async () => {
    const statuses = await Promise.all(
      ["/swimmers/abc", "/lessons/abc", "/lessons/abc/calendar.ics"].map(
        async (path) => `${path} ${(await get(path, stranger)).status}`,
      ),
    );
    expect(statuses.filter((status) => status.endsWith(" 500"))).toEqual([]);
  });
});
