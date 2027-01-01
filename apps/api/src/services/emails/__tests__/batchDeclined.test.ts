import { describe, expect, it } from "vitest";
import { render as renderReactEmail } from "@react-email/render";

import { buildBatchIcs } from "../batchIcs";
import { batchEmailKind, type BatchEmailPayload } from "../batchTypes";
import { applySendTimeFilter, buildBatchSubject, evaluateBatchSupersede } from "../sender";
import Batch from "../templates/Batch";

const LESSON_IDS = [
  "aaaaaaaa-0000-0000-0000-000000000001",
  "aaaaaaaa-0000-0000-0000-000000000002",
];

function declinedPayload(overrides: Partial<BatchEmailPayload> = {}): BatchEmailPayload {
  return {
    batchId: "cccccccc-0000-0000-0000-000000000003",
    mode: "manual",
    location: {
      id: "bbbbbbbb-0000-0000-0000-000000000002",
      name: "Egret Park",
      address: "123 Pool Ln",
      city: "Irvine",
      state: "CA",
      zip: "92620",
      isHomePool: false,
    },
    swimmerFirstNames: ["Avery"],
    lessons: LESSON_IDS.map((lessonId, index) => ({
      lessonId,
      startsAtUtc: `2026-11-0${index + 5}T18:00:00.000Z`,
      durationMinutes: 30,
      status: "declined",
      swimmerFirstNames: ["Avery"],
      calendarSequence: 0,
      wasInvited: false,
    })),
    declined: { reason: "Pool closed", refundAmountCents: 12000, newBalanceCents: 61000 },
    ...overrides,
  };
}

async function renderText(payload: BatchEmailPayload): Promise<string> {
  const text = await renderReactEmail(
    Batch({
      event: batchEmailKind("batch_canceled", payload),
      payload,
      siteUrl: "https://example.test",
      changedLessonIds: [],
      coachFirstName: "Jason",
    }),
    { plainText: true },
  );
  return text.replace(/\s+/g, " ");
}

function liveLessons(status: string) {
  return new Map(
    LESSON_IDS.map((lessonId) => [
      lessonId,
      { status, startsAt: new Date("2026-11-05T18:00:00Z"), calendarSequence: 1 },
    ]),
  );
}

describe("batch declined email", () => {
  it("is worded as a decline, with the reason, both lessons, and the refund", async () => {
    const payload = declinedPayload();
    const text = await renderText(payload);
    expect(text).toMatch(/were not booked\./i);
    expect(text).toContain("not able to confirm 2 requests for Avery: Pool closed.");
    expect(text).toContain("Nov 5");
    expect(text).toContain("Nov 6");
    expect(text).toContain("Refunded $120.00. New balance: $610.00.");
    expect(text).toContain("https://example.test/dashboard/book");
    expect(text).not.toMatch(/canceled|\u2014/i);
    expect(buildBatchSubject(batchEmailKind("batch_canceled", payload), payload, 0)).toBe(
      "2 lesson requests at Egret Park not booked",
    );
  });

  it("names each lesson's own pool when one of them was moved", async () => {
    const payload = declinedPayload();
    payload.lessons[1]!.location = { ...payload.location, name: "Heritage Park" };
    const text = await renderText(payload);
    expect(text).toContain("30 min · Egret Park");
    expect(text).toContain("30 min · Heritage Park");
    expect(buildBatchSubject("batch_declined", payload, 0)).toBe("2 lesson requests not booked");

    const calendar = buildBatchIcs({
      method: "CANCEL",
      payload,
      lessons: payload.lessons.map((lesson) => ({ ...lesson })),
    });
    expect(calendar?.body).toContain("Heritage Park");
  });

  it("leaves out the reason and refund when there are none", async () => {
    const text = await renderText(
      declinedPayload({ declined: { reason: null, refundAmountCents: null, newBalanceCents: null } }),
    );
    expect(text).toContain("requests for Avery. You are welcome");
    expect(text).not.toContain("Refunded");
  });

  it("is not dropped by the send-time filter, and carries no calendar events", () => {
    const row = { event: "batch_canceled" as const, payload: declinedPayload() };
    expect(applySendTimeFilter(row, liveLessons("declined"), Date.now())).toEqual({
      kept: [],
      changedLessonIds: [],
    });
  });

  it("is never superseded by another email about the batch", async () => {
    // No database here: a decline must return before the newer-row lookup.
    const payload = declinedPayload();
    const row = {
      batchId: payload.batchId,
      event: "batch_canceled" as const,
      payload,
      createdAt: new Date(),
    };
    expect(await evaluateBatchSupersede(row, liveLessons("declined"))).toBeNull();
  });

  it("still expects canceled lessons on an ordinary cancel", () => {
    const { declined: _declined, ...payload } = declinedPayload();
    const row = { event: "batch_canceled" as const, payload };
    expect(applySendTimeFilter(row, liveLessons("canceled"), Date.now()).changedLessonIds).toEqual([]);
    expect(applySendTimeFilter(row, liveLessons("declined"), Date.now()).changedLessonIds).toEqual(
      LESSON_IDS,
    );
  });
});
