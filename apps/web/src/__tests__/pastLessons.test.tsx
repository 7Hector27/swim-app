// Covers the merged GET /lessons response shape ({ items, total }) for the
// filter=past branch after /lessons/count was absorbed. The parse used to be
// UpcomingLessonSchema.array(); if it ever regresses, past lessons silently
// stop appearing on the parent lessons page and the swimmer profile — both
// of which are smoke-tested at the render level below.

import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

import type { UpcomingLesson } from "@swim-app/shared";

const mockFetch = vi.fn();
global.fetch = mockFetch;

process.env["NEXT_PUBLIC_API_URL"] = "http://localhost:3001";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { mockRouterReplace, mockSearchParams } = vi.hoisted(() => ({
  mockRouterReplace: vi.fn(),
  mockSearchParams: new URLSearchParams(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockRouterReplace, push: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => mockSearchParams,
}));

// SwimmerProfileContent toggles via a server action and useActionState; stub
// both so the render test doesn't drag the server-action module in.
const { mockUseActionState } = vi.hoisted(() => ({ mockUseActionState: vi.fn() }));
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return { ...actual, useActionState: mockUseActionState };
});
vi.mock("@/content/EditSwimmerContent/actions", () => ({
  toggleSwimmerPublic: vi.fn(),
}));

import { fetchPastLessons } from "../lib/api/lessons";
import ParentLessonsContent from "../content/ParentLessonsContent/ParentLessonsContent";
import SwimmerProfileContent from "../content/SwimmerProfileContent/SwimmerProfileContent";

const SWIMMER_ID = "11111111-1111-4111-8111-111111111111";

const PAST_LESSON_ID = "22222222-2222-4222-8222-222222222222";

const NOW_ISO = "2026-10-26T17:00:00.000Z";

const pastLesson: UpcomingLesson = {
  id: PAST_LESSON_ID,
  locationId: "33333333-3333-4333-8333-333333333333",
  locationName: "Rose Bowl Aquatics Center",
  startsAt: "2026-10-14T16:30:00-07:00",
  durationMinutes: 45,
  type: "private",
  status: "completed",
  swimmers: [{ swimmerId: SWIMMER_ID, firstName: "Maya", lastName: "Rivera" }],
  expiresAt: null,
  approvedAt: null,
  declinedAt: null,
  declineReason: null,
  movedAt: null,
  previousStartsAt: null,
  createdAt: "2026-10-10T09:00:00-07:00",
  batchId: null,
  batchMode: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockUseActionState.mockReturnValue([{ status: "idle" }, vi.fn(), false]);
  // Reset the shared URLSearchParams between tests so a seeded tab value
  // from one test doesn't bleed into the next.
  for (const key of Array.from(mockSearchParams.keys())) mockSearchParams.delete(key);
});

describe("fetchPastLessons — parses the merged { items, total } response", () => {
  it("extracts items from a real { items, total } body for filter=past", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ items: [pastLesson], total: 1 }),
    });

    const result = await fetchPastLessons("tok");

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.items).toHaveLength(1);
      expect(result.data.items[0]?.id).toBe(PAST_LESSON_ID);
      expect(result.data.nextCursor).toBeNull();
    }
    // Confirms the fetcher really hit the filter=past branch of the merged endpoint.
    const [calledUrl] = mockFetch.mock.calls[0] ?? [];
    expect(String(calledUrl)).toContain("filter=past");
  });

  it("returns a schema error when the server emits the legacy array shape (regression guard)", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [pastLesson],
    });

    const result = await fetchPastLessons("tok");

    // The old shape no longer parses — the schema-error branch kicks in,
    // which is exactly how a schema mismatch surfaces today.
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("schema");
  });
});

describe("fetchPastLessons — error branches", () => {
  it("returns a server error on a non-2xx response", async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });

    const result = await fetchPastLessons("tok");

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("server");
  });
});

describe("Past lessons render on the parent lessons page", () => {
  it("renders a past lesson row under the Past tab", () => {
    mockSearchParams.set("tab", "past");
    render(
      <ParentLessonsContent
        initialLessons={[]}
        initialHasMore={false}
        initialPast={[pastLesson]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    const row = screen
      .getAllByRole("link")
      .find((element) => element.getAttribute("href") === `/dashboard/lessons/${pastLesson.id}`);
    expect(row).toBeDefined();
    expect(row?.textContent).toMatch(/Maya/);
    expect(screen.queryByText(/No past lessons yet/i)).toBeNull();
  });
});

describe("Parent lessons — pool name and address on the row", () => {
  // Directions moved to the Next lesson card. Past rows now carry just the
  // pool name and address lines (no Directions link, no Home pool chip),
  // since tapping a past lesson opens its detail page.
  const sharedPoolPastLesson: UpcomingLesson = {
    ...pastLesson,
    id: "44444444-4444-4444-8444-444444444444",
    locationName: "Rose Bowl Aquatics Center",
    isHomePool: false,
    locationAddress: "360 N Arroyo Blvd",
    locationCity: "Pasadena",
    locationState: "CA",
    locationZip: "91103",
  };
  const homePoolPastLesson: UpcomingLesson = {
    ...pastLesson,
    id: "55555555-5555-4555-8555-555555555555",
    locationName: "Rivera home pool",
    isHomePool: true,
    locationAddress: "12 Dove Court",
    locationCity: "Pasadena",
    locationState: "CA",
    locationZip: "91104",
  };

  it("shared pool past row shows pool name and address but no row-level Directions or Home pool chip", () => {
    mockSearchParams.set("tab", "past");
    render(
      <ParentLessonsContent
        initialLessons={[]}
        initialHasMore={false}
        initialPast={[sharedPoolPastLesson]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    expect(screen.getByText(/Rose Bowl Aquatics Center/)).toBeInTheDocument();
    expect(screen.getByText(/360 N Arroyo Blvd, Pasadena, CA 91103/)).toBeInTheDocument();
    expect(screen.queryByText(/Home pool/)).toBeNull();
    expect(screen.queryByRole("link", { name: /Directions/ })).toBeNull();
  });

  it("home pool past row shows pool name and address but no Home pool chip and no Directions link", () => {
    mockSearchParams.set("tab", "past");
    render(
      <ParentLessonsContent
        initialLessons={[]}
        initialHasMore={false}
        initialPast={[homePoolPastLesson]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    expect(screen.getByText(/Rivera home pool/)).toBeInTheDocument();
    expect(screen.getByText(/12 Dove Court, Pasadena, CA 91104/)).toBeInTheDocument();
    expect(screen.queryByText(/Home pool/)).toBeNull();
    expect(screen.queryByRole("link", { name: /Directions/ })).toBeNull();
  });
});

describe("Past lessons render on the swimmer profile page", () => {
  const baseSwimmer = {
    id: SWIMMER_ID,
    firstName: "Maya",
    lastName: "Rivera",
    birthDate: "2015-04-18",
    sex: "female" as const,
    isPublic: false,
    createdAt: "2024-01-10T12:00:00-08:00",
    updatedAt: "2026-10-10T12:00:00-07:00",
    clubs: [],
    currentLeagues: [],
  };

  const emptyProgress = {
    skills: [],
    startProgress: [],
    headPositionOverall: null,
    coachingPriorities: [],
    latestCoachingNotes: [],
    latestCoachingPriority: null,
  };

  it("includes the past lesson in the Recent column", () => {
    render(
      <SwimmerProfileContent
        swimmer={baseSwimmer}
        householdRole="owner"
        clubsResult={{ ok: true, data: [] }}
        progress={{ ok: true, data: emptyProgress }}
        scoreHistory={{ ok: true, data: { points: [], recentChanges: [], milestones: [], measurements: [], seasonSummary: null } }}
        personalBests={{ ok: true, data: { personalBests: [] } }}
        upcomingLessons={{ ok: true, data: [] }}
        pastLessons={{ ok: true, data: [pastLesson] }}
      />,
    );
    expect(screen.getByRole("heading", { name: /^recent$/i })).toBeInTheDocument();
    // The row links to /dashboard/lessons/:id — finding that href proves the
    // past lesson actually rendered instead of the empty-state message.
    const rows = screen
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href") === `/dashboard/lessons/${pastLesson.id}`);
    expect(rows.length).toBeGreaterThan(0);
    expect(screen.queryByText(/No lessons scheduled yet/i)).toBeNull();
  });
});
