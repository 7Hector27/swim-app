import { afterAll, afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { eq, inArray } from "drizzle-orm";
import { createApp } from "../../app";
import { meetEntries, meetSwims, meets, profiles } from "../../db/schema";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  hardDeleteSwimmer,
  usaStandardSetIdForTests,
} from "./helpers";

const logger = pino({ level: "silent" });
const app = createApp(logger);

const createdSwimmerIds = new Set<string>();
const createdMeetIds = new Set<string>();

afterEach(async () => {
  if (createdMeetIds.size > 0) {
    const meetIds = [...createdMeetIds];
    await adminDb().delete(meetEntries).where(inArray(meetEntries.meetId, meetIds));
    await adminDb().delete(meetSwims).where(inArray(meetSwims.meetId, meetIds));
    await adminDb().delete(meets).where(inArray(meets.id, meetIds));
    createdMeetIds.clear();
  }
  for (const swimmerId of createdSwimmerIds) {
    await hardDeleteSwimmer(swimmerId).catch(() => {});
  }
  createdSwimmerIds.clear();
});

afterAll(async () => {
  await closeAdminDb();
});

async function makeCoach(userId: string): Promise<void> {
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, userId));
}

async function createParentSwimmer(
  accessToken: string,
  overrides: Partial<{
    firstName: string;
    lastName: string;
    birthDate: string;
    sex: "female" | "male";
  }> = {},
): Promise<string> {
  const res = await request(app)
    .post("/swimmers")
    .set("Authorization", `Bearer ${accessToken}`)
    .send({
      firstName: overrides.firstName ?? "Results",
      lastName: overrides.lastName ?? "Tester",
      birthDate: overrides.birthDate ?? "2015-06-01",
      sex: overrides.sex ?? "female",
      isPublic: false,
      clubs: [],
    });
  expect(res.status).toBe(201);
  const swimmerId = res.body.id as string;
  createdSwimmerIds.add(swimmerId);
  return swimmerId;
}

async function createMeet(coachToken: string, name: string, startDate: string): Promise<string> {
  const res = await request(app)
    .post("/coach/meets")
    .set("Authorization", `Bearer ${coachToken}`)
    .send({ name, startDate, endDate: startDate, course: "scy" });
  expect(res.status).toBe(201);
  const meetId = res.body.id as string;
  createdMeetIds.add(meetId);
  return meetId;
}

async function createSwim(
  coachToken: string,
  swimmerId: string,
  meetId: string,
  distance: number,
  stroke: "free" | "back" | "breast" | "fly" | "im",
  timeString: string,
  swumOn: string,
  options: { isDq?: boolean } = {},
): Promise<string> {
  const payload: Record<string, unknown> = {
    meetId,
    eventDistance: distance,
    eventStroke: stroke,
    course: "scy",
    swumOn,
  };
  if (options.isDq) {
    payload["isDq"] = true;
  } else {
    payload["timeString"] = timeString;
  }
  const res = await request(app)
    .post(`/coach/swimmers/${swimmerId}/meet-swims`)
    .set("Authorization", `Bearer ${coachToken}`)
    .send(payload);
  expect(res.status).toBe(201);
  return res.body.id as string;
}

describe("GET /coach/standards/sets", () => {
  it("returns the USA Swimming set with ISL inside the shared validity window, and filters by onDate", async () => {
    const coach = await createTestUser("standards-sets-coach");
    await makeCoach(coach.userId);
    try {
      // 2026-06-15 lands inside both USA Swimming (2024-09-01 → 2028-08-31)
      // and ISL (2026-01-01 → 2027-08-31). Both seeds live in migrations.
      const insideBoth = await request(app)
        .get("/coach/standards/sets?onDate=2026-06-15")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(insideBoth.status).toBe(200);
      const keysInside = (insideBoth.body.sets as Array<{ key: string }>).map((set) => set.key);
      expect(keysInside).toContain("usa-swimming");
      expect(keysInside).toContain("isl");

      // 2025-06-15 pre-dates the ISL validity window; only USA Swimming
      // should come back.
      const beforeIsl = await request(app)
        .get("/coach/standards/sets?onDate=2025-06-15")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(beforeIsl.status).toBe(200);
      const keysBefore = (beforeIsl.body.sets as Array<{ key: string }>).map((set) => set.key);
      expect(keysBefore).toContain("usa-swimming");
      expect(keysBefore).not.toContain("isl");

      // Age groups for USA Swimming come back as part of the summary.
      const usa = (insideBoth.body.sets as Array<{ key: string; ageGroups: unknown[] }>).find(
        (set) => set.key === "usa-swimming",
      );
      expect(usa?.ageGroups.length).toBeGreaterThan(0);
    } finally {
      await coach.cleanup();
    }
  });
});

describe("PUT /coach/meets/:id/entries", () => {
  it("replaces the roster atomically; empty array clears it", async () => {
    const parent = await createTestUser("entries-put-parent");
    const coach = await createTestUser("entries-put-coach");
    await makeCoach(coach.userId);
    try {
      const swimmerA = await createParentSwimmer(parent.accessToken, { firstName: "Ava" });
      const swimmerB = await createParentSwimmer(parent.accessToken, { firstName: "Ben" });
      const swimmerC = await createParentSwimmer(parent.accessToken, { firstName: "Cal" });
      const meetId = await createMeet(coach.accessToken, "Entries Meet", "2025-07-01");

      // Replace with A + B.
      let res = await request(app)
        .put(`/coach/meets/${meetId}/entries`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ swimmerIds: [swimmerA, swimmerB] });
      expect(res.status).toBe(200);
      let ids = (res.body.entries as Array<{ swimmerId: string }>).map((row) => row.swimmerId);
      expect(ids.sort()).toEqual([swimmerA, swimmerB].sort());

      // Replace with just C. A and B are gone.
      res = await request(app)
        .put(`/coach/meets/${meetId}/entries`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ swimmerIds: [swimmerC] });
      expect(res.status).toBe(200);
      ids = (res.body.entries as Array<{ swimmerId: string }>).map((row) => row.swimmerId);
      expect(ids).toEqual([swimmerC]);

      // Confirm via GET.
      const get = await request(app)
        .get(`/coach/meets/${meetId}/entries`)
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(get.status).toBe(200);
      expect((get.body.entries as Array<{ swimmerId: string }>).map((row) => row.swimmerId)).toEqual(
        [swimmerC],
      );

      // Empty array clears the roster.
      res = await request(app)
        .put(`/coach/meets/${meetId}/entries`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ swimmerIds: [] });
      expect(res.status).toBe(200);
      expect(res.body.entries).toEqual([]);
    } finally {
      if (createdMeetIds.size > 0) {
        const meetIds = [...createdMeetIds];
        await adminDb().delete(meetEntries).where(inArray(meetEntries.meetId, meetIds));
        await adminDb().delete(meetSwims).where(inArray(meetSwims.meetId, meetIds));
        await adminDb().delete(meets).where(inArray(meets.id, meetIds));
        createdMeetIds.clear();
      }
      await parent.cleanup();
      await coach.cleanup();
    }
  });

  it("rejects a non-existent swimmer id and leaves the roster untouched", async () => {
    const parent = await createTestUser("entries-invalid-parent");
    const coach = await createTestUser("entries-invalid-coach");
    await makeCoach(coach.userId);
    try {
      const swimmerA = await createParentSwimmer(parent.accessToken);
      const meetId = await createMeet(coach.accessToken, "Entries Bad Meet", "2025-07-01");

      // Seed with A.
      let res = await request(app)
        .put(`/coach/meets/${meetId}/entries`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ swimmerIds: [swimmerA] });
      expect(res.status).toBe(200);

      // Try to replace with A + a random non-existent uuid.
      res = await request(app)
        .put(`/coach/meets/${meetId}/entries`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          swimmerIds: [swimmerA, "99999999-9999-9999-9999-999999999999"],
        });
      expect(res.status).toBe(422);
      expect(res.body.error).toBe("invalid_swimmer");

      // Roster is still just A — nothing was deleted or inserted.
      const after = await request(app)
        .get(`/coach/meets/${meetId}/entries`)
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect((after.body.entries as Array<{ swimmerId: string }>).map((row) => row.swimmerId)).toEqual(
        [swimmerA],
      );
    } finally {
      if (createdMeetIds.size > 0) {
        const meetIds = [...createdMeetIds];
        await adminDb().delete(meetEntries).where(inArray(meetEntries.meetId, meetIds));
        await adminDb().delete(meetSwims).where(inArray(meetSwims.meetId, meetIds));
        await adminDb().delete(meets).where(inArray(meets.id, meetIds));
        createdMeetIds.clear();
      }
      await parent.cleanup();
      await coach.cleanup();
    }
  });
});

describe("GET /coach/meets/:id/pbs-before", () => {
  it("returns best non-DQ time per (event, stroke, course) across swims NOT at this meet", async () => {
    const parent = await createTestUser("pbs-before-parent");
    const coach = await createTestUser("pbs-before-coach");
    await makeCoach(coach.userId);
    try {
      const swimmerId = await createParentSwimmer(parent.accessToken);
      const earlier = await createMeet(coach.accessToken, "Earlier Meet", "2025-05-01");
      const target = await createMeet(coach.accessToken, "Target Meet", "2025-07-01");

      // Two 50 free swims at the earlier meet: 35.00 then 34.00 (new best).
      await createSwim(coach.accessToken, swimmerId, earlier, 50, "free", "35.00", "2025-05-01");
      await createSwim(coach.accessToken, swimmerId, earlier, 50, "free", "34.00", "2025-05-01");
      // A DQ at the earlier meet: must be excluded from PB-before even if its
      // time is faster than the non-DQ best.
      await createSwim(coach.accessToken, swimmerId, earlier, 100, "back", "1:20.00", "2025-05-01", {
        isDq: true,
      });
      // A clean 100 back at the earlier meet.
      await createSwim(coach.accessToken, swimmerId, earlier, 100, "back", "1:25.00", "2025-05-01");

      // A 50 free at the TARGET meet — this one must not count as "before".
      await createSwim(coach.accessToken, swimmerId, target, 50, "free", "33.00", "2025-07-01");

      const res = await request(app)
        .get(`/coach/meets/${target}/pbs-before`)
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);

      const rows = res.body.rows as Array<{
        swimmerId: string;
        personalBests: Array<{
          eventDistance: number;
          eventStroke: string;
          course: string;
          timeHundredths: number;
        }>;
      }>;
      const mine = rows.find((row) => row.swimmerId === swimmerId);
      expect(mine).toBeDefined();
      const pbsByKey = new Map(
        mine!.personalBests.map((pb) => [`${pb.eventDistance}|${pb.eventStroke}|${pb.course}`, pb]),
      );
      // 50 free: best-before is 3400 (34.00 at the earlier meet), not 3300.
      expect(pbsByKey.get("50|free|scy")?.timeHundredths).toBe(3400);
      // 100 back: 1:25.00 = 8500. The DQ row at 1:20.00 is excluded.
      expect(pbsByKey.get("100|back|scy")?.timeHundredths).toBe(8500);
    } finally {
      if (createdMeetIds.size > 0) {
        const meetIds = [...createdMeetIds];
        await adminDb().delete(meetEntries).where(inArray(meetEntries.meetId, meetIds));
        await adminDb().delete(meetSwims).where(inArray(meetSwims.meetId, meetIds));
        await adminDb().delete(meets).where(inArray(meets.id, meetIds));
        createdMeetIds.clear();
      }
      await parent.cleanup();
      await coach.cleanup();
    }
  });
});

describe("DELETE /coach/meets/:id/entries/:swimmerId", () => {
  it("takes a swimmer without swims off the meet, and refuses once they have one", async () => {
    const parent = await createTestUser("skip-entry-parent");
    const coach = await createTestUser("skip-entry-coach");
    await makeCoach(coach.userId);
    try {
      const swimmerA = await createParentSwimmer(parent.accessToken, { firstName: "Ava" });
      const swimmerB = await createParentSwimmer(parent.accessToken, { firstName: "Ben" });
      const target = await createMeet(coach.accessToken, "Skip Meet", "2025-07-01");
      await request(app)
        .put(`/coach/meets/${target}/entries`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ swimmerIds: [swimmerA, swimmerB] });
      await createSwim(coach.accessToken, swimmerA, target, 50, "free", "35.00", "2025-07-01");

      function removeEntry(swimmerId: string, accessToken: string) {
        return request(app)
          .delete(`/coach/meets/${target}/entries/${swimmerId}`)
          .set("Authorization", `Bearer ${accessToken}`);
      }
      async function listedMeet() {
        const response = await request(app)
          .get("/coach/meets")
          .set("Authorization", `Bearer ${coach.accessToken}`);
        return (response.body as Array<{ id: string }>).find((meet) => meet.id === target);
      }

      expect((await removeEntry(swimmerB, parent.accessToken)).status).toBe(403);
      expect(await listedMeet()).toMatchObject({ swimmerCount: 2, enteredCount: 1, pbCount: 0, firstSwimCount: 1 });

      // Saving the whole list can't drop a swimmer with a swim either.
      const replaceEntries = (swimmerIds: string[]) =>
        request(app)
          .put(`/coach/meets/${target}/entries`)
          .set("Authorization", `Bearer ${coach.accessToken}`)
          .send({ swimmerIds });
      const dropped = await replaceEntries([swimmerB]);
      expect(dropped.status).toBe(409);
      expect(dropped.body).toEqual({ error: "swimmer_has_swims" });
      const kept = await replaceEntries([swimmerA, swimmerB]);
      expect(kept.status).toBe(200);
      expect(kept.body).toMatchObject({ swimmerIdsWithTimes: [swimmerA] });

      const refused = await removeEntry(swimmerA, coach.accessToken);
      expect(refused.status).toBe(409);
      expect(refused.body).toEqual({ error: "swimmer_has_swims" });

      expect((await removeEntry(swimmerB, coach.accessToken)).status).toBe(204);
      expect(await listedMeet()).toMatchObject({ swimmerCount: 1, enteredCount: 1 });
      expect((await removeEntry(swimmerB, coach.accessToken)).status).toBe(404);
    } finally {
      if (createdMeetIds.size > 0) {
        const meetIds = [...createdMeetIds];
        await adminDb().delete(meetEntries).where(inArray(meetEntries.meetId, meetIds));
        await adminDb().delete(meetSwims).where(inArray(meetSwims.meetId, meetIds));
        await adminDb().delete(meets).where(inArray(meets.id, meetIds));
        createdMeetIds.clear();
      }
      await parent.cleanup();
      await coach.cleanup();
    }
  });
});

describe("GET /coach/meets/:id/results", () => {
  it("summarizes a meet: counts PBs and first swims, excludes DQ rows, counts who is entered", async () => {
    const parent = await createTestUser("results-parent");
    const coach = await createTestUser("results-coach");
    await makeCoach(coach.userId);
    try {
      const swimmerA = await createParentSwimmer(parent.accessToken, { firstName: "Ava" });
      const swimmerB = await createParentSwimmer(parent.accessToken, { firstName: "Ben" });
      const earlier = await createMeet(coach.accessToken, "Earlier Meet", "2025-05-01");
      const target = await createMeet(coach.accessToken, "Target Meet", "2025-07-01");

      // Set the meet's standard set so the endpoint can resolve it.
      const setId = await usaStandardSetIdForTests();
      await request(app)
        .patch(`/coach/meets/${target}`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ standardSetId: setId });

      // Pre-history: Ava has a 50 free at 35.00 at the earlier meet. Ben has none.
      await createSwim(coach.accessToken, swimmerA, earlier, 50, "free", "35.00", "2025-05-01");

      // At the target meet: Ava swims 50 free 34.00 (PB), Ben swims 50 free DQ.
      await createSwim(coach.accessToken, swimmerA, target, 50, "free", "34.00", "2025-07-01");
      await createSwim(coach.accessToken, swimmerB, target, 50, "free", "40.00", "2025-07-01", {
        isDq: true,
      });
      // Ava's first 50 back ever: a first swim, not a PB.
      await createSwim(coach.accessToken, swimmerA, target, 50, "back", "45.00", "2025-07-01");

      // Entries: A, B, and a third swimmer who is still to enter.
      const swimmerC = await createParentSwimmer(parent.accessToken, { firstName: "Cal" });
      await request(app)
        .put(`/coach/meets/${target}/entries`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({ swimmerIds: [swimmerA, swimmerB, swimmerC] });

      const res = await request(app)
        .get(`/coach/meets/${target}/results`)
        .set("Authorization", `Bearer ${coach.accessToken}`);
      expect(res.status).toBe(200);
      const body = res.body as {
        summary: Record<string, number>;
        swimmers: Array<{
          swimmerId: string;
          firstName: string;
          events: Array<{ eventStroke: string; isDq: boolean; isPb: boolean; isFirstSwim: boolean }>;
        }>;
      };

      expect(body.summary).toMatchObject({
        pbCount: 1,
        firstSwimCount: 1,
        dqCount: 1,
        swimCount: 3,
        enteredCount: 2,
        swimmerCount: 3,
      });

      const avaCard = body.swimmers.find((card) => card.swimmerId === swimmerA);
      expect(avaCard).toMatchObject({ pbCount: 1, firstSwimCount: 1 });
      const avaFree = avaCard!.events.find((event) => event.eventStroke === "free");
      const avaBack = avaCard!.events.find((event) => event.eventStroke === "back");
      expect(avaFree).toMatchObject({ isPb: true, isFirstSwim: false });
      expect(avaBack).toMatchObject({ isPb: false, isFirstSwim: true });

      // The meets list counts the same swims the same way.
      const list = await request(app)
        .get("/coach/meets")
        .set("Authorization", `Bearer ${coach.accessToken}`);
      const listed = (list.body as Array<{ id: string }>).find((meet) => meet.id === target);
      expect(listed).toMatchObject(body.summary);

      // Ben's card shows a DQ event; the DQ never counts as a PB.
      const benCard = body.swimmers.find((card) => card.swimmerId === swimmerB);
      expect(benCard).toBeDefined();
      expect(benCard!.events[0]?.isDq).toBe(true);
      expect(benCard!.events[0]).toMatchObject({ isPb: false, isFirstSwim: false });
    } finally {
      if (createdMeetIds.size > 0) {
        const meetIds = [...createdMeetIds];
        await adminDb().delete(meetEntries).where(inArray(meetEntries.meetId, meetIds));
        await adminDb().delete(meetSwims).where(inArray(meetSwims.meetId, meetIds));
        await adminDb().delete(meets).where(inArray(meets.id, meetIds));
        createdMeetIds.clear();
      }
      await parent.cleanup();
      await coach.cleanup();
    }
  });
});
