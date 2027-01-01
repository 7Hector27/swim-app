// Neither families nor the coach can book a home pool or move a lesson into it
// until the coach approves it (ADR 044).

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray, isNull } from "drizzle-orm";

import { createApp } from "../../app";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  settleAndCleanupCoachNotificationsForHousehold,
  type TestUser,
} from "./helpers";
import { lockHomePoolsForChange } from "../../lib/homePoolLessons";
import {
  availabilityOverrides,
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  profiles,
  swimmers,
} from "../../db/schema";

type PoolStatus = "approved" | "pending" | "rejected";

const app = createApp(pino({ level: "silent" }));
const NOT_APPROVED = { error: "home_pool_not_approved" };

// 4 PM Pacific standard time, about two weeks out.
const lessonDay = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const startsAt = `${lessonDay}T16:00:00-08:00`;

let owner: TestUser;
let coach: TestUser;
let swimmerId: string;
let sharedPoolId: string;
let homePoolId: string;

async function setPoolStatus(approvalStatus: PoolStatus): Promise<void> {
  await adminDb()
    .update(lessonLocations)
    .set({ approvalStatus })
    .where(eq(lessonLocations.id, homePoolId));
}

async function seedLesson(locationId: string): Promise<string> {
  const rows = await adminDb()
    .insert(lessons)
    .values({
      householdId: owner.householdId,
      locationId,
      startsAt: new Date(startsAt),
      durationMinutes: 30,
      type: "private",
      status: "approved",
      requestedBy: owner.userId,
    })
    .returning({ id: lessons.id });
  const lessonId = rows[0]!.id;
  await adminDb().insert(lessonSwimmers).values({ lessonId, swimmerId });
  return lessonId;
}

function send(method: "post" | "patch", path: string, user: TestUser, body: object) {
  return request(app)[method](path).set("Authorization", `Bearer ${user.accessToken}`).send(body);
}

function batchBody() {
  return {
    mode: "manual",
    householdId: owner.householdId,
    locationId: homePoolId,
    picks: [16, 17].map((hour) => ({
      startsAt: `${lessonDay}T${hour}:00:00-08:00`,
      durationMinutes: 30,
      swimmerIds: [swimmerId],
    })),
  };
}

beforeAll(async () => {
  owner = await createTestUser("pool-approval-owner");
  coach = await createTestUser("pool-approval-coach");
  await adminDb().update(profiles).set({ role: "coach" }).where(eq(profiles.id, coach.userId));
  const swimmerRows = await adminDb()
    .insert(swimmers)
    .values({
      firstName: "Lily",
      lastName: "Integration",
      birthDate: "2016-01-01",
      sex: "female",
      isPublic: false,
      householdId: owner.householdId,
    })
    .returning({ id: swimmers.id });
  swimmerId = swimmerRows[0]!.id;
  const sharedRows = await adminDb()
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(and(isNull(lessonLocations.householdId), eq(lessonLocations.isActive, true)))
    .limit(1);
  sharedPoolId = sharedRows[0]!.id;
});

beforeEach(async () => {
  const rows = await adminDb()
    .insert(lessonLocations)
    .values({
      name: "Test Home Pool",
      address: "1 Test St",
      city: "Testville",
      zip: "90000",
      householdId: owner.householdId,
      approvalStatus: "pending",
    })
    .returning({ id: lessonLocations.id });
  homePoolId = rows[0]!.id;
});

afterEach(async () => {
  // Moving a lesson queues a coach alert and a family email.
  await settleAndCleanupCoachNotificationsForHousehold(owner.householdId);
  const lessonRows = await adminDb()
    .select({ id: lessons.id })
    .from(lessons)
    .where(eq(lessons.householdId, owner.householdId));
  await adminDb()
    .delete(lessonEmailOutbox)
    .where(
      inArray(
        lessonEmailOutbox.lessonId,
        lessonRows.map((lesson) => lesson.id),
      ),
    );
  await adminDb().delete(lessonSwimmers).where(eq(lessonSwimmers.swimmerId, swimmerId));
  await adminDb().delete(lessons).where(eq(lessons.householdId, owner.householdId));
  await adminDb().delete(lessonLocations).where(eq(lessonLocations.id, homePoolId));
});

afterAll(async () => {
  await adminDb().delete(swimmers).where(eq(swimmers.id, swimmerId));
  await owner.cleanup();
  await coach.cleanup();
  await closeAdminDb();
});

describe("family bookings at a home pool the coach hasn't approved", () => {
  it.each(["pending", "rejected"] as const)("refuses a %s pool on every route", async (status) => {
    await setPoolStatus(status);
    const lessonId = await seedLesson(sharedPoolId);

    const responses = [
      await send("post", "/lessons", owner, {
        locationId: homePoolId,
        startsAt,
        durationMinutes: 30,
        swimmerIds: [swimmerId],
      }),
      await send("post", "/lessons/batch/preview", owner, batchBody()),
      await send("post", "/lessons/batch", owner, batchBody()),
      await send("patch", `/lessons/${lessonId}`, owner, { locationId: homePoolId }),
    ];
    for (const response of responses) {
      expect(response.status).toBe(422);
      expect(response.body).toEqual(NOT_APPROVED);
    }

    const savedLessons = await adminDb()
      .select({ id: lessons.id, locationId: lessons.locationId })
      .from(lessons)
      .where(eq(lessons.householdId, owner.householdId));
    expect(savedLessons).toEqual([{ id: lessonId, locationId: sharedPoolId }]);
  });

  it("accepts the pool once the coach approves it", async () => {
    await setPoolStatus("approved");
    const response = await send("post", "/lessons/batch/preview", owner, batchBody());
    expect(response.status).toBe(200);
  });

  it("still lets the family change the time of a lesson already at that pool", async () => {
    const lessonId = await seedLesson(homePoolId);
    const response = await send("patch", `/lessons/${lessonId}`, owner, {
      locationId: homePoolId,
      startsAt: `${lessonDay}T17:00:00-08:00`,
    });
    // The time itself may be closed on the coach's calendar.
    expect(response.body.error).not.toBe(NOT_APPROVED.error);
  });

});

describe("coach bookings at a home pool that isn't approved", () => {
  function coachRequests() {
    const weeklyBody = {
      mode: "weekly",
      householdId: owner.householdId,
      locationId: homePoolId,
      pattern: [{ weekday: 3, timeOfDay: "16:00", durationMinutes: 30, swimmerIds: [swimmerId] }],
      startDate: lessonDay,
      weeks: 2,
    };
    const submitFields = { chargeType: "balance", confirmedPoolMoves: [] };
    return [
      {
        path: "/coach/lessons",
        body: {
          householdId: owner.householdId,
          locationId: homePoolId,
          startsAt,
          durationMinutes: 30,
          swimmerIds: [swimmerId],
          chargeType: "balance",
          overrideWindow: true,
        },
      },
      { path: "/coach/batches/preview", body: batchBody() },
      { path: "/coach/batches", body: { ...batchBody(), ...submitFields } },
      { path: "/coach/batches/preview", body: weeklyBody },
      { path: "/coach/batches", body: { ...weeklyBody, ...submitFields } },
    ];
  }

  it.each(["pending", "rejected"] as const)("refuses a %s pool on every route", async (status) => {
    await setPoolStatus(status);
    for (const { path, body } of coachRequests()) {
      const response = await send("post", path, coach, body);
      expect(response.status, path).toBe(422);
      expect(response.body, path).toEqual(NOT_APPROVED);
    }
    const savedLessons = await adminDb()
      .select({ id: lessons.id })
      .from(lessons)
      .where(eq(lessons.householdId, owner.householdId));
    expect(savedLessons).toEqual([]);
  });

  it("no longer refuses the pool once it's approved", async () => {
    await setPoolStatus("approved");
    const previews = coachRequests().filter((entry) => entry.path.endsWith("/preview"));
    for (const { path, body } of previews) {
      const response = await send("post", path, coach, body);
      expect(response.status, JSON.stringify(response.body)).toBe(200);
    }
  });
});

describe("moving a lesson into a home pool", () => {
  async function moveToHomePool(role: "family" | "coach") {
    const lessonId = await seedLesson(sharedPoolId);
    const response = await send("patch", `/lessons/${lessonId}`, role === "coach" ? coach : owner, {
      locationId: homePoolId,
    });
    const savedLessons = await adminDb()
      .select({ locationId: lessons.locationId })
      .from(lessons)
      .where(eq(lessons.id, lessonId));
    return { response, savedLocationId: savedLessons[0]!.locationId };
  }

  it.each([
    ["family", "pending"],
    ["family", "rejected"],
    ["coach", "pending"],
    ["coach", "rejected"],
  ] as const)("refuses the %s when the pool is %s", async (role, status) => {
    await setPoolStatus(status);
    const { response, savedLocationId } = await moveToHomePool(role);
    expect(response.status).toBe(422);
    expect(response.body).toEqual(NOT_APPROVED);
    expect(savedLocationId).toBe(sharedPoolId);
  });

  it.each(["family", "coach"] as const)("allows the %s once the pool is approved", async (role) => {
    await setPoolStatus("approved");
    const { response } = await moveToHomePool(role);
    // The time itself may be closed on the coach's calendar.
    expect(response.body.error).not.toBe(NOT_APPROVED.error);
  });
});

describe("booking while the pool is being deleted", () => {
  const POOL_UNAVAILABLE = { error: "pool_unavailable" };
  let overrideId: string;

  // Open all day, so nothing but the pool can refuse these bookings.
  beforeAll(async () => {
    const rows = await adminDb()
      .insert(availabilityOverrides)
      .values({
        kind: "custom_hours",
        startDate: lessonDay,
        endDate: lessonDay,
        startTime: "08:00",
        endTime: "20:00",
      })
      .returning({ id: availabilityOverrides.id });
    overrideId = rows[0]!.id;
  });

  afterAll(async () => {
    await adminDb().delete(availabilityOverrides).where(eq(availabilityOverrides.id, overrideId));
  });

  // The request passes its first pool check, waits for the lock, and finds the
  // pool gone. It only waits if the route really takes the lock.
  async function sendDuringDelete(
    method: "post" | "patch",
    path: string,
    user: TestUser,
    body: object,
  ): Promise<request.Response> {
    let pendingResponse: Promise<request.Response> | undefined;
    await adminDb().transaction(async (tx) => {
      await lockHomePoolsForChange(tx, owner.householdId);
      pendingResponse = send(method, path, user, body).then((response) => response);
      const settledEarly = await Promise.race([
        pendingResponse.then((response) => response.body as unknown),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      expect(settledEarly, path).toBeNull();
      await tx
        .update(lessonLocations)
        .set({ isActive: false })
        .where(eq(lessonLocations.id, homePoolId));
    });
    return pendingResponse!;
  }

  function singleBody() {
    return { locationId: homePoolId, startsAt, durationMinutes: 30, swimmerIds: [swimmerId] };
  }

  it.each([
    ["family single", "/lessons", () => owner, singleBody],
    ["family several dates", "/lessons/batch", () => owner, batchBody],
    [
      "coach single",
      "/coach/lessons",
      () => coach,
      () => ({ ...singleBody(), householdId: owner.householdId, chargeType: "free" }),
    ],
    [
      "coach several dates",
      "/coach/batches",
      () => coach,
      () => ({ ...batchBody(), chargeType: "free", confirmedPoolMoves: [] }),
    ],
  ])("refuses a %s booking", async (_label, path, user, body) => {
    await setPoolStatus("approved");
    const response = await sendDuringDelete("post", path, user(), body());
    expect(response.status).toBe(422);
    expect(response.body).toEqual(POOL_UNAVAILABLE);
    const savedLessons = await adminDb()
      .select({ id: lessons.id })
      .from(lessons)
      .where(eq(lessons.householdId, owner.householdId));
    expect(savedLessons).toEqual([]);
  });

  it("refuses to move a lesson into the pool", async () => {
    await setPoolStatus("approved");
    const lessonId = await seedLesson(sharedPoolId);
    const response = await sendDuringDelete("patch", `/lessons/${lessonId}`, owner, {
      locationId: homePoolId,
    });
    expect(response.status).toBe(422);
    expect(response.body).toEqual(POOL_UNAVAILABLE);
  });
});
