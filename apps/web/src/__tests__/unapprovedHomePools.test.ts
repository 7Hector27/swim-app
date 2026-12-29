// Home pools the coach hasn't approved can't be booked, so the booking and
// reschedule pages must not offer them.

import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchLocations: vi.fn(),
  fetchLesson: vi.fn(),
  bookProps: vi.fn(),
  rescheduleProps: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: vi.fn(), notFound: vi.fn() }));
vi.mock("@/lib/requireAuth", () => ({
  requireAuth: async () => ({ profile: { id: "parent-1", role: "parent" }, accessToken: "token" }),
}));
vi.mock("@/lib/api/households", () => ({
  fetchHousehold: async () => ({ ok: true, household: { id: "household-1", myRole: "owner" } }),
}));
vi.mock("@/lib/api/swimmers", () => ({ fetchSwimmers: async () => ({ ok: true, data: [] }) }));
vi.mock("@/lib/api/balance", () => ({ fetchBalance: async () => null }));
vi.mock("@/lib/api/lessons", () => ({
  fetchLocations: mocks.fetchLocations,
  fetchLesson: mocks.fetchLesson,
  fetchParentPoolClosures: async () => ({ ok: true, data: [] }),
  fetchParentPoolClosuresYearly: async () => ({ ok: true, data: [] }),
}));
vi.mock("@/components/BookGate/BookPageAutoGate", () => ({ default: () => null }));
vi.mock("@/components/BookGate", () => ({ BookPageAutoGate: () => null }));
vi.mock("@/content/BookCalendarContent", () => ({
  default: (props: unknown) => {
    mocks.bookProps(props);
    return null;
  },
}));
vi.mock("@/content/RescheduleContent", () => ({
  default: (props: unknown) => {
    mocks.rescheduleProps(props);
    return null;
  },
}));

import BookPage from "../app/dashboard/book/page";
import ReschedulePage from "../app/dashboard/lessons/[id]/reschedule/page";

function makePool(id: string, approvalStatus: string, isHomePool = true) {
  return {
    id,
    name: id,
    isHomePool,
    isDefaultHomePool: id === "pending",
    isActive: true,
    priority: 1,
    approvalStatus,
  };
}

function locationIds(props: { locations: { id: string }[] }): string[] {
  return props.locations.map((location) => location.id);
}

beforeEach(() => {
  mocks.bookProps.mockClear();
  mocks.rescheduleProps.mockClear();
  mocks.fetchLocations.mockResolvedValue({
    ok: true,
    data: [
      makePool("shared", "approved", false),
      makePool("approved", "approved"),
      makePool("pending", "pending"),
      makePool("rejected", "rejected"),
    ],
  });
});

describe("home pools waiting for approval", () => {
  it("are left out of the booking page, even as the family's default", async () => {
    const page = (await BookPage({ searchParams: Promise.resolve({}) })) as ReactElement;
    renderToStaticMarkup(page);
    const props = mocks.bookProps.mock.calls[0]![0];
    expect(locationIds(props)).toEqual(["shared", "approved"]);
    expect(props.preselectedLocationId).toBe("shared");
    expect(props.hasHomePool).toBe(true);
  });

  it("are left out of the reschedule page, except the lesson's own pool", async () => {
    const startsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    for (const [locationId, expected] of [
      ["shared", ["shared", "approved"]],
      ["pending", ["shared", "approved", "pending"]],
    ] as const) {
      mocks.rescheduleProps.mockClear();
      mocks.fetchLesson.mockResolvedValue({ ok: true, lesson: { id: "lesson-1", locationId, startsAt } });
      const page = (await ReschedulePage({ params: Promise.resolve({ id: "lesson-1" }) })) as ReactElement;
      renderToStaticMarkup(page);
      expect(locationIds(mocks.rescheduleProps.mock.calls[0]![0])).toEqual(expected);
    }
  });
});
