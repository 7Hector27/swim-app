// Family detail page's Swimmers section (CoachFamilyDetailContent).
//
// Three rendering modes pinned here:
//   1. { ok: false } → the dedicated family-swimmers-error block
//      renders (never falls back to "No swimmers yet" — that would
//      hide a real outage behind an empty-state).
//   2. { ok: true, data: [] } → the "No swimmers yet." copy.
//   3. { ok: true, data: [sw, …] } → one row per swimmer, each a
//      link to /coach/swimmers/[id].

import { vi, describe, expect, it, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";

import type {
  BalanceHistoryResponse,
  BalanceResponse,
  CoachSwimmer,
} from "@swim-app/shared";

vi.mock("../content/CoachFamilyDetailContent/actions", () => ({
  fetchCashOutPreviewAction: vi.fn(),
  executeCashOutAction: vi.fn(),
  markCashRefundHandledAction: vi.fn(),
  refreshFamilyBalanceAction: vi.fn().mockResolvedValue({ ok: false }),
  fetchMoreFamilyHistoryAction: vi.fn().mockResolvedValue({ ok: false }),
  submitCoachAdjustmentAction: vi.fn(),
}));

import CoachFamilyDetailContent from "../content/CoachFamilyDetailContent/CoachFamilyDetailContent";

const HOUSEHOLD_ID = "11111111-1111-1111-1111-111111111111";

const BASE_BALANCE: BalanceResponse = {
  balanceCents: 10_000,
  approximatePrivateHours: 0.5,
  effectiveUsualGroupSize: 1,
  alwaysChargeOneKidRate: false,
  allowFourKidLessons: false,
};
const BASE_HISTORY: BalanceHistoryResponse = { entries: [], nextCursor: null };

const SAMPLE_SWIMMER: CoachSwimmer = {
  id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
  firstName: "Alex",
  lastName: "Smith",
  age: 10,
  sex: "male",
  isPublic: false,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
  clubs: [],
  currentLeagues: [],
  memberNames: ["Jane Smith"],
  lastLesson: null,
  nextLesson: null,
  householdName: "Smith household",
  birthMonthYear: "2014-01",
};

function renderDetail(swimmers: Parameters<typeof CoachFamilyDetailContent>[0]["swimmers"]) {
  return render(
    <CoachFamilyDetailContent
      householdId={HOUSEHOLD_ID}
      householdName="Smith household"
      memberFullNames={["Jane Smith"]}
      activeSwimmerCount={1}
      swimmers={swimmers}
      initialBalance={BASE_BALANCE}
      initialHistory={BASE_HISTORY}
      initialNeedsManualJobs={[]}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("CoachFamilyDetailContent — Swimmers section", () => {
  it("renders the swimmers-failure InlineError (not the empty state) when swimmers.ok === false", () => {
    renderDetail({ ok: false });

    expect(screen.getByTestId("family-swimmers-error")).toBeInTheDocument();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/couldn't load swimmers/i);

    // The empty-state copy must NOT appear — collapsing a failed fetch
    // into "No swimmers yet" would hide the problem behind legitimate
    // UI, and the coach would never think to retry.
    expect(screen.queryByText(/no swimmers yet/i)).toBeNull();
    expect(screen.queryByTestId("family-swimmers-list")).toBeNull();
  });

  it("renders the 'No swimmers yet.' empty state on an ok-but-empty response", () => {
    renderDetail({ ok: true, data: [] });

    expect(screen.getByText(/no swimmers yet/i)).toBeInTheDocument();
    expect(screen.queryByTestId("family-swimmers-error")).toBeNull();
    expect(screen.queryByTestId("family-swimmers-list")).toBeNull();
  });

  it("renders one row per swimmer linking to /coach/swimmers/[id] when the list is populated", () => {
    renderDetail({ ok: true, data: [SAMPLE_SWIMMER] });

    const list = screen.getByTestId("family-swimmers-list");
    expect(list).toBeInTheDocument();
    const link = within(list).getByRole("link", { name: /Alex Smith/ });
    expect(link).toHaveAttribute("href", `/coach/swimmers/${SAMPLE_SWIMMER.id}`);
    expect(screen.queryByTestId("family-swimmers-error")).toBeNull();
    expect(screen.queryByText(/no swimmers yet/i)).toBeNull();
  });
});
