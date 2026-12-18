import { afterAll, afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray } from "drizzle-orm";
import { createApp } from "../../app";
import { meetEntries, meetSwims, meets, profiles } from "../../db/schema";
import { adminDb, closeAdminDb, createTestUser, hardDeleteSwimmer } from "./helpers";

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

async function createParentSwimmer(accessToken: string): Promise<string> {
  const res = await request(app)
    .post("/swimmers")
    .set("Authorization", `Bearer ${accessToken}`)
    .send({
      firstName: "AtomicSave",
      lastName: "Tester",
      birthDate: "2015-06-01",
      sex: "female" as const,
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
): Promise<string> {
  const res = await request(app)
    .post(`/coach/swimmers/${swimmerId}/meet-swims`)
    .set("Authorization", `Bearer ${coachToken}`)
    .send({
      meetId,
      eventDistance: distance,
      eventStroke: stroke,
      course: "scy",
      timeString,
      swumOn,
    });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

async function fetchSwimsByIds(ids: string[]): Promise<Map<string, number | null>> {
  const rows = await adminDb()
    .select({ id: meetSwims.id, timeHundredths: meetSwims.timeHundredths })
    .from(meetSwims)
    .where(inArray(meetSwims.id, ids));
  return new Map(rows.map((row) => [row.id, row.timeHundredths]));
}

describe("POST /coach/meets/:id/swimmers/:swimmerId/save — atomic", () => {
  it("rolls back every change when any row fails validation", async () => {
    const parent = await createTestUser("atomic-save-parent");
    const coach = await createTestUser("atomic-save-coach");
    await makeCoach(coach.userId);

    try {
      const swimmerId = await createParentSwimmer(parent.accessToken);
      const meetId = await createMeet(coach.accessToken, "Atomic Meet", "2025-06-01");

      // Seed two already-saved swims that the request will try to touch:
      //   - swimToDelete: will be in deleteSwimIds.
      //   - swimToPatch: will get a new time via patches.
      const swimToDelete = await createSwim(
        coach.accessToken, swimmerId, meetId, 50, "free", "35.00", "2025-06-01",
      );
      const swimToPatch = await createSwim(
        coach.accessToken, swimmerId, meetId, 100, "free", "1:10.00", "2025-06-01",
      );

      // Create rows: one valid, one that fails validation (distance 123 is
      // not a legal event). The whole request must roll back.
      const saveRes = await request(app)
        .post(`/coach/meets/${meetId}/swimmers/${swimmerId}/save`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          deleteSwimIds: [swimToDelete],
          patches: [{ swimId: swimToPatch, timeString: "1:05.00" }],
          creates: [
            { eventDistance: 50, eventStroke: "back", course: "scy", timeString: "40.00" },
            { eventDistance: 123, eventStroke: "free", course: "scy", timeString: "25.00" },
          ],
        });

      expect(saveRes.status).toBe(422);
      expect(saveRes.body.error).toBe("save_validation_failed");
      expect(saveRes.body.rowErrors).toContainEqual({
        phase: "create",
        index: 1,
        error: "invalid_event",
      });

      // Nothing persisted: swimToDelete is still there, swimToPatch still
      // has its original time, and no new swims exist for this swimmer at
      // this meet beyond the two seeded ones.
      const states = await fetchSwimsByIds([swimToDelete, swimToPatch]);
      expect(states.get(swimToDelete)).toBe(3500);
      expect(states.get(swimToPatch)).toBe(7000);

      const allAtMeet = await adminDb()
        .select({ id: meetSwims.id })
        .from(meetSwims)
        .where(and(eq(meetSwims.meetId, meetId), eq(meetSwims.swimmerId, swimmerId)));
      expect(allAtMeet.map((row) => row.id).sort()).toEqual(
        [swimToDelete, swimToPatch].sort(),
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

  it("applies deletes, patches, and creates in one transaction on the happy path", async () => {
    const parent = await createTestUser("atomic-save-ok-parent");
    const coach = await createTestUser("atomic-save-ok-coach");
    await makeCoach(coach.userId);

    try {
      const swimmerId = await createParentSwimmer(parent.accessToken);
      const meetId = await createMeet(coach.accessToken, "Atomic OK Meet", "2025-06-01");

      const swimToDelete = await createSwim(
        coach.accessToken, swimmerId, meetId, 50, "free", "35.00", "2025-06-01",
      );
      const swimToPatch = await createSwim(
        coach.accessToken, swimmerId, meetId, 100, "free", "1:10.00", "2025-06-01",
      );

      const saveRes = await request(app)
        .post(`/coach/meets/${meetId}/swimmers/${swimmerId}/save`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          deleteSwimIds: [swimToDelete],
          patches: [{ swimId: swimToPatch, timeString: "1:05.00" }],
          creates: [
            { eventDistance: 50, eventStroke: "back", course: "scy", timeString: "40.00" },
            { eventDistance: 100, eventStroke: "back", course: "scy", isDq: true },
          ],
        });

      expect(saveRes.status).toBe(200);
      expect(saveRes.body).toEqual({ deleted: 1, patched: 1, created: 2 });

      // Patch applied, delete happened, both new rows present (one is a DQ
      // with a null time).
      const remaining = await adminDb()
        .select({
          id: meetSwims.id,
          timeHundredths: meetSwims.timeHundredths,
          isDq: meetSwims.isDq,
          eventDistance: meetSwims.eventDistance,
          eventStroke: meetSwims.eventStroke,
        })
        .from(meetSwims)
        .where(and(eq(meetSwims.meetId, meetId), eq(meetSwims.swimmerId, swimmerId)));

      expect(remaining.length).toBe(3);
      const patched = remaining.find((row) => row.id === swimToPatch);
      expect(patched?.timeHundredths).toBe(6500);
      expect(remaining.some((row) => row.id === swimToDelete)).toBe(false);
      const dqRow = remaining.find((row) => row.isDq);
      expect(dqRow?.timeHundredths).toBeNull();
      expect(dqRow?.eventStroke).toBe("back");
      expect(dqRow?.eventDistance).toBe(100);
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

  it("patches a saved swim's event and rejects an invalid event", async () => {
    const parent = await createTestUser("atomic-save-event-parent");
    const coach = await createTestUser("atomic-save-event-coach");
    await makeCoach(coach.userId);

    try {
      const swimmerId = await createParentSwimmer(parent.accessToken);
      const meetId = await createMeet(coach.accessToken, "Event Meet", "2025-06-01");
      const swimId = await createSwim(
        coach.accessToken, swimmerId, meetId, 50, "free", "35.00", "2025-06-01",
      );

      // Happy path: 50 Free -> 50 Back
      const okRes = await request(app)
        .post(`/coach/meets/${meetId}/swimmers/${swimmerId}/save`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          deleteSwimIds: [],
          patches: [{ swimId, eventDistance: 50, eventStroke: "back" }],
          creates: [],
        });
      expect(okRes.status).toBe(200);
      expect(okRes.body).toEqual({ deleted: 0, patched: 1, created: 0 });

      const after = await adminDb()
        .select({
          id: meetSwims.id,
          eventDistance: meetSwims.eventDistance,
          eventStroke: meetSwims.eventStroke,
          timeHundredths: meetSwims.timeHundredths,
        })
        .from(meetSwims)
        .where(eq(meetSwims.id, swimId));
      expect(after[0]?.eventDistance).toBe(50);
      expect(after[0]?.eventStroke).toBe("back");
      expect(after[0]?.timeHundredths).toBe(3500);

      // Now try to patch to an impossible combo: 500 Back isn't a legal
      // event. Must 422 and leave the row at 50 Back.
      const badRes = await request(app)
        .post(`/coach/meets/${meetId}/swimmers/${swimmerId}/save`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          deleteSwimIds: [],
          patches: [{ swimId, eventDistance: 500, eventStroke: "back" }],
          creates: [],
        });
      expect(badRes.status).toBe(422);
      expect(badRes.body.rowErrors).toContainEqual({
        phase: "patch",
        index: 0,
        error: "invalid_event",
      });

      const stillBack = await adminDb()
        .select({
          eventDistance: meetSwims.eventDistance,
          eventStroke: meetSwims.eventStroke,
        })
        .from(meetSwims)
        .where(eq(meetSwims.id, swimId));
      expect(stillBack[0]?.eventStroke).toBe("back");
      expect(stillBack[0]?.eventDistance).toBe(50);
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

  it("returns 422 with swim_not_found when a delete id belongs to a different swimmer", async () => {
    const parent = await createTestUser("atomic-save-xswim-parent");
    const coach = await createTestUser("atomic-save-xswim-coach");
    await makeCoach(coach.userId);

    try {
      const swimmerA = await createParentSwimmer(parent.accessToken);
      // Second swimmer under the same parent.
      const resB = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send({
          firstName: "Second",
          lastName: "Swimmer",
          birthDate: "2014-06-01",
          sex: "male" as const,
          isPublic: false,
          clubs: [],
        });
      expect(resB.status).toBe(201);
      const swimmerB = resB.body.id as string;
      createdSwimmerIds.add(swimmerB);

      const meetId = await createMeet(coach.accessToken, "Cross Meet", "2025-06-01");
      const swimB = await createSwim(
        coach.accessToken, swimmerB, meetId, 50, "free", "40.00", "2025-06-01",
      );

      // Try to "save" for swimmerA while deleting a swim that belongs to B.
      const saveRes = await request(app)
        .post(`/coach/meets/${meetId}/swimmers/${swimmerA}/save`)
        .set("Authorization", `Bearer ${coach.accessToken}`)
        .send({
          deleteSwimIds: [swimB],
          patches: [],
          creates: [],
        });

      expect(saveRes.status).toBe(422);
      expect(saveRes.body.error).toBe("save_validation_failed");
      expect(saveRes.body.rowErrors).toContainEqual({
        phase: "delete",
        index: 0,
        error: "swim_not_found",
      });

      const states = await fetchSwimsByIds([swimB]);
      expect(states.has(swimB)).toBe(true);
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
