// submitEvaluation's lesson-link behaviour:
// - Valid lessonId is forwarded as-is to POST /coach/swimmers/:id/sessions.
// - A 400 "Invalid lessonId: ..." from the server triggers a silent retry
//   without the lesson link, so a stale deep-link never costs the coach
//   their work.
// Guards ADR 022 addendum (see docs/decisions/022-...).

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: { session: { access_token: "test-token" } },
      }),
    },
  }),
}));

vi.mock("@/lib/env", () => ({
  publicEnv: { siteUrl: "https://example.test" },
}));

import { submitEvaluation } from "@/content/EvaluateContent/actions";

const SWIMMER_ID = "aaaaaaaa-0000-4000-8000-000000000001";
const LESSON_ID = "bbbbbbbb-0000-4000-8000-000000000002";
const SKILL_ID = "cccccccc-0000-4000-8000-000000000003";
const SESSION_ID = "dddddddd-0000-4000-8000-000000000004";

function buildBody(withLesson: boolean): string {
  return JSON.stringify({
    screenSlug: "fundamentals",
    sessionDate: "2026-12-28",
    context: "practice",
    coachingPriority: "Stay streamlined",
    breathingPattern: null,
    ratings: [
      {
        skillId: SKILL_ID,
        grade: 3,
        notLegal: false,
        noConcept: false,
        side: null,
        capacityValue: null,
        capacityUnit: null,
        measurementValue: null,
        measurementUnit: null,
        golfScoreCategory: null,
        timeSeconds: null,
        strokeCountValue: null,
        note: null,
        faultTags: [],
        ratedAt: "2026-12-28T20:00:00.000Z",
      },
    ],
    ...(withLesson && { lessonId: LESSON_ID }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("submitEvaluation — lessonId payload", () => {
  it("forwards lessonId to POST /sessions when supplied", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ sessionId: SESSION_ID, ratingsCount: 1, ratingIds: [] }),
          { status: 201 },
        ),
      );

    const fd = new FormData();
    fd.set("bodyJson", buildBody(true));

    await submitEvaluation(SWIMMER_ID, { status: "idle" }, fd);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const call = fetchMock.mock.calls[0]!;
    const init = call[1] as RequestInit;
    const sentBody = JSON.parse(String(init.body)) as { lessonId?: string };
    expect(sentBody.lessonId).toBe(LESSON_ID);
  });

  it("silently retries without lessonId on a 400 lesson error from the server", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        // First attempt: server rejects the lesson link.
        new Response(
          JSON.stringify({ error: "Invalid lessonId: lesson was canceled or declined" }),
          { status: 400 },
        ),
      )
      .mockResolvedValueOnce(
        // Retry without lessonId: accepted.
        new Response(
          JSON.stringify({ sessionId: SESSION_ID, ratingsCount: 1, ratingIds: [] }),
          { status: 201 },
        ),
      );

    const fd = new FormData();
    fd.set("bodyJson", buildBody(true));

    const result = await submitEvaluation(SWIMMER_ID, { status: "idle" }, fd);

    // Two calls — the retry fired automatically.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const retryBody = JSON.parse(
      String((fetchMock.mock.calls[1]![1] as RequestInit).body),
    ) as { lessonId?: string };
    expect(retryBody.lessonId).toBeUndefined();
    // The coach's eval still landed as a success — no error surfaces.
    expect(result.status).toBe("saved");
  });

  it("does not retry when there is no lessonId in the first place", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: "Validation error" }),
          { status: 422 },
        ),
      );

    const fd = new FormData();
    fd.set("bodyJson", buildBody(false));

    await submitEvaluation(SWIMMER_ID, { status: "idle" }, fd);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
