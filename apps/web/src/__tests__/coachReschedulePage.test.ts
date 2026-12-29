// Regression test for the "coach reschedule crashes" bug Jason flagged.
//
// The old /coach/lessons/[id]/reschedule/page.tsx called the parent-only
// /locations and /pool-closures helpers; both are gated by requireParent
// on the API, so a coach got 403 and the page surfaced "We couldn't load
// this page". Stub fetch so every parent-only endpoint returns 403 and
// every coach endpoint returns 200, then confirm the page resolves for
// both a shared-pool and a home-pool lesson.

// @vitest-environment node

import { vi, describe, it, expect, beforeEach } from "vitest";

const { mockFetch, mockNotFound, mockRedirect, mockRequireAuth, mockContent } = vi.hoisted(() => ({
  mockFetch: vi.fn(),
  mockNotFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  mockRedirect: vi.fn((target: string) => {
    throw new Error(`NEXT_REDIRECT:${target}`);
  }),
  mockRequireAuth: vi.fn(),
  mockContent: vi.fn((_props: Record<string, unknown>) => null),
}));

vi.stubGlobal("fetch", mockFetch);

vi.mock("next/navigation", () => ({
  notFound: mockNotFound,
  redirect: mockRedirect,
}));
vi.mock("@/lib/requireAuth", () => ({ requireAuth: mockRequireAuth }));
vi.mock("@/components/AccountInactiveScreen", () => ({ default: () => null }));
vi.mock("@/content/CoachRescheduleContent", () => ({
  default: (props: Record<string, unknown>) => mockContent(props),
}));

process.env["NEXT_PUBLIC_API_URL"] = "http://api.local";

const COACH_AUTH = {
  profile: {
    id: "coach-1",
    email: "jason@example.com",
    fullName: "Jason",
    phone: null,
    role: "coach" as const,
  },
  accessToken: "coach-token",
};

const LESSON_ID = "11111111-1111-1111-1111-111111111111";
const HOUSEHOLD_ID = "22222222-2222-2222-2222-222222222222";
const SHARED_POOL_ID = "33333333-3333-3333-3333-333333333333";
const HOME_POOL_ID = "44444444-4444-4444-4444-444444444444";

interface MakeCoachLessonArgs {
  locationId: string;
  isHomePool: boolean;
  locationName: string;
}

function makeCoachLesson(args: MakeCoachLessonArgs) {
  return {
    id: LESSON_ID,
    householdId: HOUSEHOLD_ID,
    householdName: "Smith",
    locationId: args.locationId,
    locationName: args.locationName,
    locationAddress: "100 Main St",
    locationCity: "Pasadena",
    locationState: "CA",
    locationZip: "91101",
    isHomePool: args.isHomePool,
    startsAt: "2026-12-15T22:00:00.000Z",
    durationMinutes: 30 as const,
    type: "private" as const,
    status: "approved" as const,
    swimmers: [
      {
        swimmerId: "55555555-5555-5555-5555-555555555555",
        firstName: "Alex",
        lastName: "Smith",
        age: 8,
        clubName: null,
        lastLesson: null,
        lastEval: null,
        totalCount: 0,
        firstLessonAt: null,
        lastFocus: null,
      },
    ],
    expiresAt: null,
    approvedAt: "2026-11-01T00:00:00.000Z",
    declinedAt: null,
    declineReason: null,
    movedAt: null,
    previousStartsAt: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    anonymizedAt: null,
    family: {
      householdId: HOUSEHOLD_ID,
      householdName: "Smith",
      ownerFullName: "Pat Smith",
      ownerEmail: null,
      ownerPhone: null,
      balanceCents: 0,
      approximatePrivateHours: 0,
    },
    booking: {
      bookedByName: "Pat Smith",
      bookedOnDate: "2026-11-01",
      chargedCents: null,
    },
  };
}

const sharedPool = {
  id: SHARED_POOL_ID,
  name: "Egret Park",
  address: "500 Egret Way",
  city: "Pasadena",
  state: "CA",
  zip: "91101",
  isHomePool: false,
  isActive: true,
  priority: 1,
  isDefaultHomePool: false,
  approvalStatus: "approved" as const,
  approvalReason: null,
  driveTimeFailedAt: null,
};

const homePool = {
  id: HOME_POOL_ID,
  name: "Smith backyard",
  address: "742 Evergreen Terrace",
  city: "Pasadena",
  state: "CA",
  zip: "91101",
  isHomePool: true,
  isActive: true,
  priority: 999,
  isDefaultHomePool: true,
  approvalStatus: "approved" as const,
  approvalReason: null,
  driveTimeFailedAt: null,
  driveMinutes: 12,
  defaultSharedPoolName: "Egret Park",
};

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function routeMockFetch(
  lesson: ReturnType<typeof makeCoachLesson>,
  homePoolStatus: "approved" | "pending" | "rejected" = "approved",
) {
  mockFetch.mockImplementation((input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    // Strip the API base so the match tests just the path.
    const path = url.replace("http://api.local", "");

    // Coach endpoints — the real endpoints the page should be hitting.
    if (path === `/coach/lessons/${LESSON_ID}`) {
      return Promise.resolve(jsonResponse(200, lesson));
    }
    if (path === "/coach/locations") {
      return Promise.resolve(jsonResponse(200, [sharedPool]));
    }
    if (path === "/coach/pool-closures") {
      return Promise.resolve(jsonResponse(200, []));
    }
    if (path === "/coach/pool-closures-yearly") {
      return Promise.resolve(jsonResponse(200, []));
    }
    if (path === `/coach/households/${HOUSEHOLD_ID}/home-pools`) {
      return Promise.resolve(jsonResponse(200, [{ ...homePool, approvalStatus: homePoolStatus }]));
    }

    // Parent-only endpoints — 403 for coaches, matching the real API. The
    // page bug the test is guarding against hit these on the coach side.
    if (path === "/locations") return Promise.resolve(jsonResponse(403, { error: "forbidden" }));
    if (path === "/pool-closures") return Promise.resolve(jsonResponse(403, { error: "forbidden" }));
    if (path === "/pool-closures-yearly") return Promise.resolve(jsonResponse(403, { error: "forbidden" }));

    return Promise.resolve(jsonResponse(404, { error: "not_found" }));
  });
}

interface ContentProps {
  locations: Array<{ id: string }>;
}

async function renderPage(): Promise<ContentProps> {
  const { default: CoachLessonReschedulePage } = await import(
    "../app/coach/lessons/[id]/reschedule/page"
  );
  const element = await CoachLessonReschedulePage({ params: Promise.resolve({ id: LESSON_ID }) });
  if (element === null || element === undefined || typeof element !== "object" || !("props" in element)) {
    throw new Error("Expected the page to return a React element.");
  }
  return (element as { props: ContentProps }).props;
}

describe("coach reschedule page — parent-only routes 403 for coaches", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    mockNotFound.mockClear();
    mockRedirect.mockClear();
    mockContent.mockReset();
    mockContent.mockReturnValue(null);
    mockRequireAuth.mockReset();
    mockRequireAuth.mockResolvedValue(COACH_AUTH);
  });

  it("renders for a lesson at a shared pool without hitting parent-only endpoints", async () => {
    const lesson = makeCoachLesson({
      locationId: SHARED_POOL_ID,
      isHomePool: false,
      locationName: "Egret Park",
    });
    routeMockFetch(lesson);

    const props = await renderPage();

    const pathsHit = mockFetch.mock.calls.map((call) => {
      const [input] = call;
      const url = typeof input === "string" ? input : (input as URL | Request).toString();
      return url.replace("http://api.local", "");
    });
    expect(pathsHit).not.toContain("/locations");
    expect(pathsHit).not.toContain("/pool-closures");
    expect(pathsHit).not.toContain("/pool-closures-yearly");
    expect(pathsHit).toContain("/coach/locations");
    expect(pathsHit).toContain("/coach/pool-closures");
    expect(pathsHit).toContain("/coach/pool-closures-yearly");

    expect(props.locations.length).toBeGreaterThan(0);
  });

  it("renders for a lesson at the household's home pool", async () => {
    const lesson = makeCoachLesson({
      locationId: HOME_POOL_ID,
      isHomePool: true,
      locationName: "Smith backyard",
    });
    routeMockFetch(lesson);

    const props = await renderPage();

    expect(props.locations.some((location) => location.id === HOME_POOL_ID)).toBe(true);
    expect(props.locations.some((location) => location.id === SHARED_POOL_ID)).toBe(true);
  });

  it.each(["pending", "rejected"] as const)(
    "keeps the lesson's own %s home pool, so its time can change there",
    async (status) => {
      routeMockFetch(
        makeCoachLesson({
          locationId: HOME_POOL_ID,
          isHomePool: true,
          locationName: "Smith backyard",
        }),
        status,
      );

      const props = await renderPage();

      expect(props.locations.map((location) => location.id)).toEqual([
        HOME_POOL_ID,
        SHARED_POOL_ID,
      ]);
    },
  );

  it("doesn't offer a pending home pool to a lesson somewhere else", async () => {
    routeMockFetch(
      makeCoachLesson({
        locationId: SHARED_POOL_ID,
        isHomePool: false,
        locationName: "Egret Park",
      }),
      "pending",
    );

    const props = await renderPage();

    expect(props.locations.map((location) => location.id)).toEqual([SHARED_POOL_ID]);
  });
});
