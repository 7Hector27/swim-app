// GET /coach/notifications: filters, live "needs your OK" status, counts,
// mark-as-read, and per-coach scoping.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { eq, inArray } from "drizzle-orm";
import {
  CoachNotificationListResponseSchema,
  type CoachNotificationListResponse,
} from "@swim-app/shared";

import { createApp } from "../../app";
import { adminDb, closeAdminDb, createTestUser, type TestUser } from "./helpers";
import {
  bookingBatches,
  coachNotifications,
  lessonEmailOutbox,
  lessonLocations,
  lessonSwimmers,
  lessons,
  profiles,
  swimmers,
} from "../../db/schema";
import { db } from "../../db/client";
import {
  enqueueCoachNotification,
  type EnqueueCoachNotificationInput,
} from "../../services/notifications/outbox";

type LessonStatus = "pending" | "approved" | "canceled";

const app = createApp(pino({ level: "silent" }));

let owner: TestUser;
let coach: TestUser;
let otherCoach: TestUser;
let locationId: string;
let swimmerId: string;

async function seedLesson(status: LessonStatus, batchId?: string, daysOut = 3): Promise<string> {
  const rows = await adminDb()
    .insert(lessons)
    .values({
      householdId: owner.householdId,
      locationId,
      startsAt: new Date(Date.now() + daysOut * 24 * 60 * 60 * 1000),
      durationMinutes: 30,
      type: "private",
      status,
      requestedBy: owner.userId,
      ...(batchId && { batchId }),
    })
    .returning({ id: lessons.id });
  const lessonId = rows[0]!.id;
  await adminDb().insert(lessonSwimmers).values({ lessonId, swimmerId });
  return lessonId;
}

async function seedBatch(statuses: LessonStatus[]): Promise<string> {
  const rows = await adminDb()
    .insert(bookingBatches)
    .values({ householdId: owner.householdId, createdBy: owner.userId, mode: "manual" })
    .returning({ id: bookingBatches.id });
  const batchId = rows[0]!.id;
  for (const [index, status] of statuses.entries()) await seedLesson(status, batchId, 3 + index);
  return batchId;
}

// `minutesAgo` fixes the order between rows, which now() alone wouldn't.
async function notify(
  input: Omit<EnqueueCoachNotificationInput, "coachProfileId">,
  minutesAgo: number,
  profileId = coach.userId,
): Promise<string> {
  const { notificationId } = await db.transaction((tx) =>
    enqueueCoachNotification(tx, { ...input, coachProfileId: profileId }),
  );
  await adminDb()
    .update(coachNotifications)
    .set({ createdAt: new Date(Date.now() - minutesAgo * 60_000) })
    .where(eq(coachNotifications.id, notificationId!));
  return notificationId!;
}

async function list(query = "", user = coach): Promise<CoachNotificationListResponse> {
  const response = await request(app)
    .get(`/coach/notifications?order=chronological${query}`)
    .set("Authorization", `Bearer ${user.accessToken}`);
  expect(response.status).toBe(200);
  return CoachNotificationListResponseSchema.parse(response.body);
}

async function cleanRows(): Promise<void> {
  const coachIds = [coach.userId, otherCoach.userId];
  await adminDb().delete(coachNotifications).where(inArray(coachNotifications.profileId, coachIds));
  await adminDb().delete(lessonSwimmers).where(eq(lessonSwimmers.swimmerId, swimmerId));
  await adminDb().delete(lessons).where(eq(lessons.householdId, owner.householdId));
  await adminDb().delete(bookingBatches).where(eq(bookingBatches.householdId, owner.householdId));
}

beforeAll(async () => {
  owner = await createTestUser("notif-list-owner");
  coach = await createTestUser("notif-list-coach");
  otherCoach = await createTestUser("notif-list-other-coach");
  await adminDb()
    .update(profiles)
    .set({ role: "coach" })
    .where(inArray(profiles.id, [coach.userId, otherCoach.userId]));

  const locationRows = await adminDb()
    .select({ id: lessonLocations.id })
    .from(lessonLocations)
    .where(eq(lessonLocations.isActive, true))
    .limit(1);
  locationId = locationRows[0]!.id;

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
});

beforeEach(cleanRows);

afterAll(async () => {
  await cleanRows();
  await adminDb().delete(swimmers).where(eq(swimmers.id, swimmerId));
  await owner.cleanup();
  await coach.cleanup();
  await otherCoach.cleanup();
  await closeAdminDb();
});

describe("GET /coach/notifications titles and approval status", () => {
  it("separates an auto-approved batch from a pending one, and follows live status", async () => {
    const autoBatchId = await seedBatch(["approved", "approved"]);
    const pendingBatchId = await seedBatch(["pending", "pending", "pending"]);
    await notify({ category: "booking_request", batchId: autoBatchId, allAutoApproved: true }, 2);
    await notify({ category: "booking_request", batchId: pendingBatchId }, 1);

    const before = await list();
    expect(before.items.map((item) => [item.title, item.needsApproval, item.subject])).toEqual([
      ["3 lessons requested", true, "Lily I."],
      ["2 lessons booked", false, "Lily I."],
    ]);
    expect(before.items[0]!.clickUrl).toBe(`/coach/batches/${pendingBatchId}`);
    expect(before.needsApprovalCount).toBe(1);
    expect(JSON.stringify(before)).not.toContain("Integration");

    await adminDb()
      .update(lessons)
      .set({ status: "approved", approvedAt: new Date(), approvedBy: coach.userId })
      .where(eq(lessons.batchId, pendingBatchId));
    const after = await list();
    expect(after.items[0]).toMatchObject({ title: "3 lessons booked", needsApproval: false });
    expect(after.items[0]!.context).toContain("approved by you");
    expect(after.needsApprovalCount).toBe(0);
  });

  it("flags only the newest row for one open request", async () => {
    const lessonId = await seedLesson("pending");
    await notify({ category: "booking_request", lessonId }, 60);
    const reminderId = await notify(
      { category: "request_expiring_soon", lessonId, expiresAtLocalDisplay: "Fri, Jan 1, 2027 at 5:00 PM" },
      1,
    );
    const { items, needsApprovalCount } = await list("&filter=needs_approval");
    expect(items.map((item) => item.id)).toEqual([reminderId]);
    expect(needsApprovalCount).toBe(1);
  });

  it("counts a batch once even when one of its lessons has its own reminder", async () => {
    const batchId = await seedBatch(["pending", "pending"]);
    const batchRowId = await notify({ category: "booking_request", batchId }, 60);
    const batchLessons = await adminDb()
      .select({ id: lessons.id })
      .from(lessons)
      .where(eq(lessons.batchId, batchId));
    await notify(
      {
        category: "request_expiring_soon",
        lessonId: batchLessons[0]!.id,
        expiresAtLocalDisplay: "Fri, Jan 1, 2027 at 5:00 PM",
      },
      1,
    );
    const { items, needsApprovalCount } = await list("&filter=needs_approval");
    expect(items.map((item) => item.id)).toEqual([batchRowId]);
    expect(needsApprovalCount).toBe(1);
  });

  it("flags the moved row, not the answered batch, when a batch lesson goes back to pending", async () => {
    const batchId = await seedBatch(["pending", "pending"]);
    const batchRowId = await notify({ category: "booking_request", batchId }, 60);
    await adminDb()
      .update(lessons)
      .set({ status: "approved", approvedAt: new Date(), approvedBy: coach.userId })
      .where(eq(lessons.batchId, batchId));
    const batchLessons = await adminDb()
      .select({ id: lessons.id })
      .from(lessons)
      .where(eq(lessons.batchId, batchId));
    const movedLessonId = batchLessons[0]!.id;
    await adminDb()
      .update(lessons)
      .set({ status: "pending", approvedAt: null, approvedBy: null })
      .where(eq(lessons.id, movedLessonId));
    const movedRowId = await notify(
      { category: "parent_change", lessonId: movedLessonId, changeKind: "rescheduled" },
      1,
    );

    const { items, needsApprovalCount } = await list();
    expect(needsApprovalCount).toBe(1);
    expect(items.map((item) => [item.id, item.title, item.needsApproval])).toEqual([
      [movedRowId, "Lesson moved", true],
      [batchRowId, "1 lesson booked", false],
    ]);
  });

  it("leaves archived swimmers out of batch rows", async () => {
    const batchId = await seedBatch(["approved"]);
    await notify({ category: "booking_request", batchId, allAutoApproved: true }, 1);
    await adminDb().update(swimmers).set({ archivedAt: new Date() }).where(eq(swimmers.id, swimmerId));
    try {
      expect((await list()).items[0]!.subject).toBe("A swimmer");
    } finally {
      await adminDb().update(swimmers).set({ archivedAt: null }).where(eq(swimmers.id, swimmerId));
    }
  });

  it("flags a moved lesson that went back to pending", async () => {
    const lessonId = await seedLesson("pending");
    await notify({ category: "parent_change", lessonId, changeKind: "rescheduled" }, 1);
    const { items } = await list();
    expect(items[0]).toMatchObject({ title: "Lesson moved", icon: "request", needsApproval: true });
  });

  it("uses the number of lessons canceled, not the batch size", async () => {
    const batchId = await seedBatch(["approved", "canceled", "canceled"]);
    await notify(
      { category: "parent_change", batchId, changeKind: "batch_canceled_remaining", canceledLessonCount: 2 },
      1,
    );
    expect((await list()).items[0]!.title).toBe("2 lessons canceled");
  });
});

describe("GET /coach/notifications home pool requests", () => {
  let poolId: string;

  beforeEach(async () => {
    const poolRows = await adminDb()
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
    poolId = poolRows[0]!.id;
    // Same row shape the parent home-pool route writes.
    await adminDb().insert(coachNotifications).values({
      profileId: coach.userId,
      category: "parent_pool_added",
      urgency: "standard",
      payload: {
        kind: "parent_pool_added",
        listTitle: "Home pool needs approval",
        householdId: owner.householdId,
        poolId,
        poolName: "Test Home Pool",
        status: "pending",
        driveMinutes: 12,
      },
      clickUrl: `/coach/families/${owner.householdId}`,
      tag: `parent-pool-added:${poolId}`,
    });
  });

  afterEach(async () => {
    // Approving or rejecting a pool queues an email to the family.
    await adminDb()
      .delete(lessonEmailOutbox)
      .where(eq(lessonEmailOutbox.householdId, owner.householdId));
    await adminDb().delete(lessonLocations).where(eq(lessonLocations.id, poolId));
  });

  async function expectNoLongerWaiting(): Promise<void> {
    const { items, needsApprovalCount } = await list();
    expect(needsApprovalCount).toBe(0);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ title: "Home pool request", icon: "other", needsApproval: false });
    expect((await list("&filter=needs_approval")).items).toEqual([]);
  }

  it("needs the coach's OK while the pool is pending", async () => {
    const { items, needsApprovalCount } = await list("&filter=needs_approval");
    expect(needsApprovalCount).toBe(1);
    expect(items[0]).toMatchObject({ title: "Home pool needs approval", icon: "request", needsApproval: true });
  });

  it.each(["approve", "reject"])("stops once the coach uses %s", async (decision) => {
    const response = await request(app)
      .post(`/coach/households/${owner.householdId}/home-pools/${poolId}/${decision}`)
      .set("Authorization", `Bearer ${coach.accessToken}`)
      .send({ reason: "Test reason" });
    expect(response.status).toBe(200);
    await expectNoLongerWaiting();
  });

  it("stops when the pool is hidden, even though its status stays pending", async () => {
    await adminDb().update(lessonLocations).set({ isActive: false }).where(eq(lessonLocations.id, poolId));
    await expectNoLongerWaiting();
  });
});

describe("GET /coach/notifications filters and scoping", () => {
  it("applies each filter while counts keep covering every row", async () => {
    const pendingId = await seedLesson("pending");
    const bookedId = await seedLesson("approved");
    const canceledId = await seedLesson("canceled");
    const requestRow = await notify({ category: "booking_request", lessonId: pendingId }, 4);
    const bookedRow = await notify({ category: "auto_approved_summary", lessonId: bookedId }, 3);
    const movedRow = await notify({ category: "parent_change", lessonId: bookedId, changeKind: "rescheduled" }, 2);
    const canceledRow = await notify({ category: "parent_change", lessonId: canceledId, changeKind: "canceled" }, 1);

    const read = await request(app)
      .post(`/coach/notifications/${bookedRow}/read`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(read.status).toBe(204);

    const expected: Record<string, string[]> = {
      all: [canceledRow, movedRow, bookedRow, requestRow],
      unread: [canceledRow, movedRow, requestRow],
      needs_approval: [requestRow],
      bookings: [bookedRow, requestRow],
      cancellations: [canceledRow],
    };
    for (const [filter, ids] of Object.entries(expected)) {
      const response = await list(`&filter=${filter}`);
      expect(response.items.map((item) => item.id), filter).toEqual(ids);
      expect(response).toMatchObject({ unreadCount: 3, needsApprovalCount: 1 });
    }

    const firstPage = await list("&filter=unread&limit=2");
    const secondPage = await list("&filter=unread&limit=2&offset=2");
    expect([firstPage.hasMore, secondPage.hasMore]).toEqual([true, false]);
    expect(secondPage.items.map((item) => item.id)).toEqual([requestRow]);
  });

  it("rejects an unknown filter", async () => {
    const response = await request(app)
      .get("/coach/notifications?filter=everything")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(response.status).toBe(422);
  });

  it("never shows or marks another coach's rows, and refuses parents", async () => {
    const lessonId = await seedLesson("pending");
    const otherRow = await notify({ category: "booking_request", lessonId }, 1, otherCoach.userId);

    expect(await list()).toMatchObject({ items: [], unreadCount: 0, needsApprovalCount: 0 });
    const foreignRead = await request(app)
      .post(`/coach/notifications/${otherRow}/read`)
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect(foreignRead.status).toBe(404);
    await request(app)
      .post("/coach/notifications/read-all")
      .set("Authorization", `Bearer ${coach.accessToken}`);
    expect((await list("", otherCoach)).unreadCount).toBe(1);

    const asParent = await request(app)
      .get("/coach/notifications")
      .set("Authorization", `Bearer ${owner.accessToken}`);
    expect(asParent.status).toBe(403);
  });
});
