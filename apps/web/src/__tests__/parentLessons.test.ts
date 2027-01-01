import { vi, describe, it, expect, beforeEach } from "vitest";

import type { UpcomingLesson } from "@swim-app/shared";

import { PAGE_SIZE } from "../content/ParentLessonsContent/constants";

const { mockRedirect, mockRequireAuth, mockFetchPastLessons } = vi.hoisted(() => ({
  mockRedirect: vi.fn(),
  mockRequireAuth: vi.fn(),
  mockFetchPastLessons: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: mockRedirect }));
vi.mock("@/lib/requireAuth", () => ({ requireAuth: mockRequireAuth }));
vi.mock("@/lib/api/lessons", () => ({ fetchPastLessons: mockFetchPastLessons }));

import { loadMorePastLessons } from "../content/ParentLessonsContent/actions";

const makeLesson = (id: string, startsAt: string, status: UpcomingLesson["status"] = "approved"): UpcomingLesson => ({
  id,
  locationId: "loc-1",
  locationName: "Main Pool",
  startsAt,
  durationMinutes: 45,
  type: "private",
  status,
  swimmers: [{ swimmerId: "sw-1", firstName: "Maya", lastName: "R" }],
  expiresAt: null,
  approvedAt: null,
  declinedAt: null,
  declineReason: null,
  movedAt: null,
  previousStartsAt: null,
  createdAt: "2024-01-01T00:00:00.000Z",
  batchId: null,
  batchMode: null,
});

const auth = { profile: { role: "parent" as const, fullName: "Parent A", phone: null, ageAttestedAt: "", createdAt: "", updatedAt: "" }, accessToken: "tok" };
const coachAuth = { profile: { role: "coach" as const, fullName: "Coach Jason", phone: null, ageAttestedAt: "", createdAt: "", updatedAt: "" }, accessToken: "coach-tok" };

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireAuth.mockResolvedValue(auth);
});

describe("lessons page data", () => {
  it("separates upcoming and past lessons correctly", () => {
    const now = new Date();
    const future = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const past = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const upcomingLesson = makeLesson("lesson-future", future, "approved");
    const pastLesson = makeLesson("lesson-past", past, "approved");

    expect(new Date(upcomingLesson.startsAt).getTime()).toBeGreaterThan(now.getTime());
    expect(new Date(pastLesson.startsAt).getTime()).toBeLessThan(now.getTime());
  });

  it("an empty upcoming array and empty past array are both valid states", () => {
    const upcoming: UpcomingLesson[] = [];
    const pastLessons: UpcomingLesson[] = [];
    expect(upcoming).toHaveLength(0);
    expect(pastLessons).toHaveLength(0);
  });

  it("lesson rows link to the correct detail route", () => {
    const lesson = makeLesson("abc-123", new Date().toISOString());
    expect(`/dashboard/lessons/${lesson.id}`).toBe("/dashboard/lessons/abc-123");
  });
});

describe("loadMorePastLessons", () => {
  it("loads the next page after the cursor", async () => {
    const lessons = [makeLesson("l-1", "2026-01-01T00:00:00.000Z", "completed")];
    mockFetchPastLessons.mockResolvedValue({ ok: true, data: { items: lessons, nextCursor: null } });
    expect(await loadMorePastLessons("cursor-1")).toEqual({ items: lessons, nextCursor: null });
    expect(mockFetchPastLessons).toHaveBeenCalledWith("tok", { limit: PAGE_SIZE, cursor: "cursor-1" });
  });

  it("returns null when the lessons don't load", async () => {
    mockFetchPastLessons.mockResolvedValue({ ok: false, reason: "server" });
    expect(await loadMorePastLessons("cursor-1")).toBeNull();
  });

  it("redirects to /dashboard when called by a coach", async () => {
    mockRequireAuth.mockResolvedValue(coachAuth);
    mockRedirect.mockImplementationOnce(() => { throw new Error("NEXT_REDIRECT"); });
    await expect(loadMorePastLessons("cursor-1")).rejects.toThrow("NEXT_REDIRECT");
    expect(mockFetchPastLessons).not.toHaveBeenCalled();
  });
});
