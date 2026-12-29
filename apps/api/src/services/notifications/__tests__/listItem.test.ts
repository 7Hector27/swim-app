import { describe, expect, it } from "vitest";
import { CoachNotificationListItemSchema } from "@swim-app/shared";

import {
  buildListItem,
  type LessonStatus,
  type NotificationContext,
  type NotificationRow,
} from "../listItem";
import type { CoachNotificationPayload } from "../types";

const LESSON_ID = "11111111-1111-4111-8111-111111111111";
const BATCH_ID = "22222222-2222-4222-8222-222222222222";

function makeRow(
  payload: CoachNotificationPayload | { _scrubbed_at: string },
  overrides: Partial<NotificationRow> = {},
): NotificationRow {
  return {
    id: "33333333-3333-4333-8333-333333333333",
    category: "booking_request",
    urgency: "standard",
    payload,
    clickUrl: "https://example.test/dashboard",
    createdAt: new Date("2026-12-29T18:00:00Z"),
    readAt: null,
    lessonId: null,
    batchId: null,
    needsApproval: false,
    ...overrides,
  };
}

function makeContext(
  lessonStatuses: LessonStatus[],
  overrides: Partial<NotificationContext> = {},
): NotificationContext {
  return {
    lessons: lessonStatuses.map((status) => {
      const wasApproved = ["approved", "completed", "no_show"].includes(status);
      return { status, wasApproved, approvedByCoach: wasApproved };
    }),
    batchSwimmerNames: ["Lily C."],
    batchFirstStartsAt: null,
    ...overrides,
  };
}

function repeatStatus(status: LessonStatus, count: number): LessonStatus[] {
  return Array.from({ length: count }, () => status);
}

function batchPayload(pendingCount: number, lessonCount = 6): CoachNotificationPayload {
  return {
    kind: "booking_request_batch",
    listTitle: "New batch request",
    batchId: BATCH_ID,
    lessonCount,
    pendingCount,
    approvedCount: lessonCount - pendingCount,
    firstStartsAtLocalDisplay: "Thu, Jan 7, 2027 at 4:00 PM",
    lastStartsAtLocalDisplay: "Thu, Feb 11, 2027 at 4:00 PM",
    locationName: "Aldo House Pool",
  };
}

const LESSON_FIELDS = {
  lessonId: LESSON_ID,
  swimmerFirstNamesWithInitial: ["Lily C."],
  swimmerFullNames: ["Lily Carbajal"],
  startsAtLocalDisplay: "Wed, Dec 30, 2026 at 5:00 PM",
  locationName: "Carbajal Home Pool",
};

describe("buildListItem batch titles", () => {
  it("calls an auto-approved batch booked, never a request", () => {
    const item = buildListItem(
      makeRow(batchPayload(0, 2), { batchId: BATCH_ID }),
      makeContext(repeatStatus("approved", 2)),
    );
    expect(item).toMatchObject({
      icon: "batch_booked",
      title: "2 lessons booked",
      body: "Lily C. · first Thu, Jan 7 at 4:00 PM",
      context: "Aldo House Pool · auto-approved",
      clickUrl: `/coach/batches/${BATCH_ID}`,
    });
    expect(JSON.stringify(item).toLowerCase()).not.toContain("requested");
  });

  it("calls a pending batch requested", () => {
    const item = buildListItem(
      makeRow(batchPayload(6), { batchId: BATCH_ID, needsApproval: true }),
      makeContext(repeatStatus("pending", 6)),
    );
    expect(item).toMatchObject({
      icon: "request",
      title: "6 lessons requested",
      context: "Aldo House Pool",
      needsApproval: true,
    });
  });

  it("switches to booked with the approved count once the request is answered", () => {
    const statuses: LessonStatus[] = [...repeatStatus("approved", 4), ...repeatStatus("declined", 2)];
    const item = buildListItem(makeRow(batchPayload(6), { batchId: BATCH_ID }), makeContext(statuses));
    expect(item.title).toBe("4 lessons booked");
    expect(item.context).toBe("Aldo House Pool · approved by you");
  });

  it.each([
    ["declined", "Request declined"],
    ["expired", "Request expired"],
    ["canceled", "Request closed"],
  ] as const)("titles a fully %s batch request '%s'", (status, title) => {
    const item = buildListItem(
      makeRow(batchPayload(2, 2), { batchId: BATCH_ID }),
      makeContext(repeatStatus(status, 2)),
    );
    expect(item.title).toBe(title);
  });

  it("keeps the booked title after an approved batch is canceled", () => {
    const canceled = { status: "canceled", wasApproved: true, approvedByCoach: true } as const;
    const item = buildListItem(
      makeRow(batchPayload(2, 2), { batchId: BATCH_ID }),
      makeContext([], { lessons: [canceled, { ...canceled, status: "completed" }] }),
    );
    expect(item).toMatchObject({ title: "2 lessons booked", context: "Aldo House Pool · approved by you" });
  });

  it("does not go back to 'requested' when an approved batch has a moved, pending lesson", () => {
    const item = buildListItem(
      makeRow(batchPayload(6), { batchId: BATCH_ID, needsApproval: false }),
      makeContext([...repeatStatus("approved", 5), "pending"]),
    );
    expect(item).toMatchObject({ title: "5 lessons booked", icon: "batch_booked" });
  });

  it("counts the canceled lessons and names the batch start", () => {
    const payload: CoachNotificationPayload = {
      kind: "parent_change_batch",
      listTitle: "Batch canceled",
      batchId: BATCH_ID,
      changeKind: "batch_canceled_remaining",
      lessonCount: 5,
      locationName: "Aldo House Pool",
    };
    const item = buildListItem(
      makeRow(payload, { category: "parent_change", batchId: BATCH_ID }),
      // 6 PM LA on Dec 24 is already Dec 25 in UTC.
      makeContext(repeatStatus("canceled", 5), { batchFirstStartsAt: new Date("2026-12-25T02:00:00Z") }),
    );
    expect(item).toMatchObject({
      icon: "canceled",
      title: "5 lessons canceled",
      body: "Lily C. · batch from Dec 24",
      context: "Aldo House Pool · by the family",
    });
  });
});

describe("buildListItem lesson titles", () => {
  it("titles an auto-approved lesson 'Lesson booked' with the short name only", () => {
    const item = buildListItem(
      makeRow({ kind: "auto_approved", listTitle: "Booking auto-approved", ...LESSON_FIELDS }, { lessonId: LESSON_ID }),
      makeContext(["approved"]),
    );
    expect(item).toMatchObject({
      icon: "booked",
      title: "Lesson booked",
      body: "Lily C. · Wed, Dec 30 at 5:00 PM",
      context: "Carbajal Home Pool · auto-approved",
      clickUrl: `/coach/lessons/${LESSON_ID}`,
    });
    expect(JSON.stringify(item)).not.toContain("Lily Carbajal");
  });

  it.each([
    ["pending", "Lesson requested", "request"],
    ["approved", "Lesson booked", "booked"],
    ["declined", "Request declined", "other"],
  ] as const)("titles a %s single request '%s'", (status, title, icon) => {
    const item = buildListItem(
      makeRow({ kind: "booking_request_lesson", listTitle: "New booking request", ...LESSON_FIELDS }),
      makeContext([status]),
    );
    expect(item).toMatchObject({ title, icon });
  });

  it("never credits the coach with an approval the system made", () => {
    const item = buildListItem(
      makeRow({ kind: "booking_request_lesson", listTitle: "New booking request", ...LESSON_FIELDS }),
      makeContext([], { lessons: [{ status: "canceled", wasApproved: true, approvedByCoach: false }] }),
    );
    expect(item).toMatchObject({ title: "Lesson booked", context: "Carbajal Home Pool" });
  });

  it("titles canceled and moved lessons", () => {
    const change = {
      kind: "parent_change_lesson",
      listTitle: "",
      previousStartsAtLocalDisplay: null,
      ...LESSON_FIELDS,
    } as const;
    const canceled = buildListItem(makeRow({ ...change, changeKind: "canceled" }), makeContext(["canceled"]));
    const moved = buildListItem(makeRow({ ...change, changeKind: "rescheduled" }), makeContext(["approved"]));
    expect(canceled).toMatchObject({ title: "Lesson canceled", icon: "canceled" });
    expect(moved).toMatchObject({
      title: "Lesson moved",
      icon: "moved",
      body: "Lily C. · now Wed, Dec 30 at 5:00 PM",
      context: "Carbajal Home Pool · by the family",
    });
  });
});

describe("buildListItem edge cases", () => {
  it("returns a disabled placeholder for a scrubbed payload", () => {
    const item = buildListItem(makeRow({ _scrubbed_at: "2026-12-01" }), makeContext([]));
    expect(item).toMatchObject({ scrubbed: true, clickUrl: "", needsApproval: false, subject: null });
    expect(CoachNotificationListItemSchema.safeParse(item).success).toBe(true);
  });

  it("stops saying a home pool needs approval once it was reviewed", () => {
    const payload: CoachNotificationPayload = {
      kind: "parent_pool_added",
      listTitle: "Home pool needs approval",
      householdId: "household",
      poolId: "pool",
      poolName: "Aldo House Pool",
      status: "pending",
      driveMinutes: 12,
    };
    const waiting = buildListItem(makeRow(payload, { needsApproval: true }), makeContext([]));
    const reviewed = buildListItem(makeRow(payload), makeContext([]));
    expect(waiting).toMatchObject({ title: "Home pool needs approval", icon: "request" });
    expect(reviewed).toMatchObject({ title: "Home pool request", body: "Aldo House Pool", icon: "other" });
  });
});
