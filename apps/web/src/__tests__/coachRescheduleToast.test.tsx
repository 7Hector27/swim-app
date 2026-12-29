import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockRedirect, mockFetch } = vi.hoisted(() => ({
  mockRedirect: vi.fn((target: string) => {
    throw new Error(`NEXT_REDIRECT:${target}`);
  }),
  mockFetch: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: mockRedirect }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: "token" } } }) },
  }),
}));

import ActionToast from "../content/CoachLessonDetailContent/ActionToast";
import { coachRescheduleLessonAction } from "../content/CoachRescheduleContent/actions";
import { laDateTimeToUtcIso } from "../components/CoachTimePicker/helpers";

const NEW_START = laDateTimeToUtcIso("2026-12-30", "17:00");

function moveForm(): FormData {
  const formData = new FormData();
  formData.set("lessonId", "lesson-1");
  formData.set("newStartsAt", NEW_START);
  return formData;
}

function sentBody(callIndex: number): unknown {
  const init = mockFetch.mock.calls[callIndex]?.[1] as RequestInit;
  return JSON.parse(String(init.body));
}

beforeEach(() => {
  vi.stubGlobal("fetch", mockFetch);
  mockFetch.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("after a move", () => {
  it("lands on the lesson page with the moved toast", async () => {
    mockFetch.mockResolvedValue(new Response("{}", { status: 200 }));
    await expect(coachRescheduleLessonAction({ status: "idle" }, moveForm())).rejects.toThrow(
      "NEXT_REDIRECT:/coach/lessons/lesson-1?action=moved",
    );
  });

  it("passes the API's error code back", async () => {
    mockFetch.mockResolvedValue(
      new Response(JSON.stringify({ error: "slot_unavailable" }), { status: 422 }),
    );
    expect(await coachRescheduleLessonAction({ status: "idle" }, moveForm())).toMatchObject({
      status: "error",
      code: "slot_unavailable",
    });
  });

  it("asks to override only for a custom time", async () => {
    const warnings = {
      outsideHours: true,
      maxAdvanceExceeded: false,
      travelBufferViolated: false,
      dailyCapExceeded: false,
      blockedTimeOverlap: false,
    };
    mockFetch.mockImplementation(
      async () =>
        new Response(JSON.stringify({ error: "warnings_not_acknowledged", warnings }), {
          status: 409,
        }),
    );
    await coachRescheduleLessonAction({ status: "idle" }, moveForm());
    expect(sentBody(0)).not.toHaveProperty("overrideWindow");

    const customForm = moveForm();
    customForm.set("acknowledgedWarnings", JSON.stringify(warnings));
    expect(await coachRescheduleLessonAction({ status: "idle" }, customForm)).toEqual({
      status: "warnings",
      warnings,
    });
    expect(sentBody(1)).toMatchObject({ overrideWindow: true, acknowledgedWarnings: warnings });
  });

  it("says when the lesson moved to", () => {
    render(<ActionToast action="moved" startsAt={NEW_START} />);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Moved to Wed, Dec 30 at 5:00 PM. The family got an email.",
    );
  });
});
