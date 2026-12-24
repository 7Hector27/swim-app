// ADR 036 Phase 8 Part B Stop 3 piece 4: the parent dashboard sidebar
// gets a balance tile that renders dollars + approximate private hours
// and links to /account/balance. Visibility is scoped to owners and
// managers; viewers see no tile at all (they can't book or add funds
// anyway, so showing the balance would just be noise).

import { vi, describe, it, expect, beforeEach } from "vitest";
import { render } from "@testing-library/react";

const {
  mockRedirect,
  mockFetchSwimmers,
  mockFetchUpcomingLessons,
  mockFetchHousehold,
  mockFetchLesson,
  mockFetchClubs,
  mockFetchParentSwimmerSummaries,
  mockFetchBalance,
} = vi.hoisted(() => ({
  mockRedirect: vi.fn((target: string) => {
    throw new Error(`NEXT_REDIRECT:${target}`);
  }),
  mockFetchSwimmers: vi.fn(),
  mockFetchUpcomingLessons: vi.fn(),
  mockFetchHousehold: vi.fn(),
  mockFetchLesson: vi.fn(),
  mockFetchClubs: vi.fn(),
  mockFetchParentSwimmerSummaries: vi.fn(),
  mockFetchBalance: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: mockRedirect }));
vi.mock("@/lib/api/swimmers", () => ({ fetchSwimmers: mockFetchSwimmers }));
vi.mock("@/lib/api/lessons", () => ({
  fetchUpcomingLessons: mockFetchUpcomingLessons,
  fetchLesson: mockFetchLesson,
}));
vi.mock("@/lib/api/households", () => ({ fetchHousehold: mockFetchHousehold }));
vi.mock("@/lib/api/clubs", () => ({ fetchClubs: mockFetchClubs }));
vi.mock("@/lib/api/parentProgress", () => ({
  fetchParentSwimmerSummaries: mockFetchParentSwimmerSummaries,
}));
vi.mock("@/lib/api/balance", () => ({ fetchBalance: mockFetchBalance }));
vi.mock("@/content/ParentDashboardContent/BookingConfirmDialog", () => ({
  default: () => null,
}));
vi.mock("@/content/ParentDashboardContent/UpcomingLessonsCard", () => ({
  default: () => null,
}));
vi.mock("@/content/ParentDashboardContent/SwimmerCard", () => ({
  default: () => null,
}));

const PROFILE = {
  id: "parent-1",
  email: "parent@example.com",
  fullName: "Parent Name",
  phone: null,
  role: "parent" as const,
};

const OWNER_HOUSEHOLD = {
  id: "household-1",
  name: "Carbajal",
  myRole: "owner" as const,
  members: [],
};

const MANAGER_HOUSEHOLD = { ...OWNER_HOUSEHOLD, myRole: "manager" as const };
const VIEWER_HOUSEHOLD = { ...OWNER_HOUSEHOLD, myRole: "viewer" as const };

beforeEach(() => {
  mockRedirect.mockClear();
  mockFetchSwimmers.mockResolvedValue({ ok: true, data: [] });
  mockFetchUpcomingLessons.mockResolvedValue({
    ok: true,
    data: { items: [], total: 0 },
  });
  mockFetchLesson.mockReset();
  mockFetchClubs.mockResolvedValue({ ok: true, data: [] });
  mockFetchParentSwimmerSummaries.mockResolvedValue({
    ok: true,
    data: { summaries: [] },
  });
  mockFetchBalance.mockResolvedValue({
    balanceCents: 12_000,
    approximatePrivateHours: 1,
    effectiveUsualGroupSize: 1,
    alwaysChargeOneKidRate: false,
    allowFourKidLessons: false,
  });
});

async function renderDashboard() {
  const { default: ParentDashboardContent } = await import(
    "../content/ParentDashboardContent/ParentDashboardContent"
  );
  const element = await ParentDashboardContent({
    profile: PROFILE,
    accessToken: "token",
  });
  return render(element);
}

describe("Parent dashboard balance tile", () => {
  it("renders dollars + coverage line + Add funds link for an owner", async () => {
    mockFetchHousehold.mockResolvedValue({ ok: true, household: OWNER_HOUSEHOLD });
    // 2 lessons' worth at $120/hr → "running low" fallback trips when
    // lessonsCoveredBy <= 1. Use a balance that covers > 1 lesson so the
    // "About X hours" line renders.
    mockFetchBalance.mockResolvedValue({
      balanceCents: 24_000,
      approximatePrivateHours: 2,
      effectiveUsualGroupSize: 1,
      alwaysChargeOneKidRate: false,
      allowFourKidLessons: false,
    });
    const { queryAllByTestId, getAllByText } = await renderDashboard();
    const tiles = queryAllByTestId("dashboard-balance-tile");
    expect(tiles.length).toBeGreaterThan(0);
    const dollars = queryAllByTestId("dashboard-balance-dollars");
    expect(dollars[0]?.textContent).toBe("$240.00");
    expect(getAllByText(/About 2 hours of private lessons/i).length).toBeGreaterThan(0);
    const addFunds = getAllByText("Add funds")[0]!;
    expect(addFunds.getAttribute("href")).toBe("/account/balance");
  });

  it("renders a 'running low' coverage line when balance covers only one 30-min lesson", async () => {
    mockFetchHousehold.mockResolvedValue({ ok: true, household: OWNER_HOUSEHOLD });
    mockFetchBalance.mockResolvedValue({
      balanceCents: 6_000,
      approximatePrivateHours: 0.5,
      effectiveUsualGroupSize: 1,
      alwaysChargeOneKidRate: false,
      allowFourKidLessons: false,
    });
    const { getAllByText } = await renderDashboard();
    expect(getAllByText(/Enough for 1 more 30-minute lesson/i).length).toBeGreaterThan(0);
  });

  it("renders an empty-state coverage line when balance is zero or below", async () => {
    mockFetchHousehold.mockResolvedValue({ ok: true, household: OWNER_HOUSEHOLD });
    mockFetchBalance.mockResolvedValue({
      balanceCents: 0,
      approximatePrivateHours: 0,
      effectiveUsualGroupSize: 1,
      alwaysChargeOneKidRate: false,
      allowFourKidLessons: false,
    });
    const { getAllByText } = await renderDashboard();
    expect(getAllByText(/Add funds before booking your next lesson/i).length).toBeGreaterThan(0);
  });

  it("renders the tile for a manager", async () => {
    mockFetchHousehold.mockResolvedValue({ ok: true, household: MANAGER_HOUSEHOLD });
    const { queryAllByTestId } = await renderDashboard();
    expect(queryAllByTestId("dashboard-balance-tile").length).toBeGreaterThan(0);
  });

  it("hides the tile for a viewer", async () => {
    mockFetchHousehold.mockResolvedValue({ ok: true, household: VIEWER_HOUSEHOLD });
    const { queryAllByTestId } = await renderDashboard();
    expect(queryAllByTestId("dashboard-balance-tile")).toHaveLength(0);
  });

  it("hides the tile when the balance fetch fails (fetchBalance → null)", async () => {
    mockFetchHousehold.mockResolvedValue({ ok: true, household: OWNER_HOUSEHOLD });
    mockFetchBalance.mockResolvedValue(null);
    const { queryAllByTestId } = await renderDashboard();
    expect(queryAllByTestId("dashboard-balance-tile")).toHaveLength(0);
  });

  it("hides the tile when the household lookup fails (defense-in-depth viewer default)", async () => {
    mockFetchHousehold.mockResolvedValue({ ok: false, status: 500 });
    const { queryAllByTestId } = await renderDashboard();
    expect(queryAllByTestId("dashboard-balance-tile")).toHaveLength(0);
  });
});
