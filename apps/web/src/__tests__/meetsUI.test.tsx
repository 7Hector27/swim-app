import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

// mockUseActionState lets individual tests inject a specific action state.
// All other tests get the idle default set in beforeEach.
const { mockUseActionState, searchParams } = vi.hoisted(() => ({
  mockUseActionState: vi.fn(),
  searchParams: { value: "" },
}));
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return { ...actual, useActionState: mockUseActionState };
});

vi.mock("@/components/ConfirmDialog", () => ({
  default: (props: { title: string }) => <div data-testid="confirm-dialog">{props.title}</div>,
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(searchParams.value),
}));
vi.mock("@/content/CoachMeetsContent/actions", async () => {
  const actual = await vi.importActual<typeof import("@/content/CoachMeetsContent/actions")>(
    "@/content/CoachMeetsContent/actions",
  );
  return { ...actual, createMeetInline: vi.fn() };
});

// MeetsPanel is the body of the Meets tab inside the new /coach/meets shell.
// These assertions used to render CoachMeetsContent directly; now they go
// straight at the panel so the tests don't have to supply fixtures for the
// other three tabs' data.
import MeetsPanel from "../content/CoachMeetsContent/MeetsPanel";
import TimesTab from "../content/CoachSwimmerDetailContent/tabs/TimesTab";

vi.mock("@/components/AddNoteForm", () => ({ default: () => <div data-testid="add-note-form" /> }));

// ── Fixtures ──────────────────────────────────────────────────────────────────

const MEET_ID = "11111111-0000-0000-0000-000000000001";
const SWIMMER_ID = "22222222-0000-0000-0000-000000000001";
const SWIM_ID = "33333333-0000-0000-0000-000000000001";

const now = "2025-01-01T00:00:00.000Z";

const STANDARD_SET_ID = "cccccccc-0000-0000-0000-000000000001";

const testMeet = {
  id: MEET_ID,
  name: "Spring Invitational",
  startDate: "2025-03-15",
  endDate: "2025-03-15",
  course: "scy" as const,
  standardSetId: STANDARD_SET_ID,
  swimCount: 1,
  standardSetName: "USA Swimming Motivational",
  pbCount: 0,
  newCutCount: 0,
  firstSwimCount: 0,
  dqCount: 0,
  swimmerCount: 1,
  enteredCount: 1,
  createdAt: now,
  updatedAt: now,
};

const testSwim = {
  id: SWIM_ID,
  swimmerId: SWIMMER_ID,
  swimmerFirstName: "Alex",
  swimmerLastName: "Smith",
  swimType: "meet" as const,
  meetId: MEET_ID,
  meetName: "Spring Invitational",
  meetStartDate: "2025-03-15",
  eventDistance: 100,
  eventStroke: "free" as const,
  course: "scy" as const,
  timeHundredths: 5830,
  timeString: "58.30",
  isDq: false,
  swumOn: "2025-03-15",
  createdAt: now,
};

const testPersonalBest = {
  eventDistance: 100,
  eventStroke: "free" as const,
  course: "scy" as const,
  timeHundredths: 5830,
  timeString: "58.30",
  swimId: SWIM_ID,
};

// ── MeetsPanel ─────────────────────────────────────────────────────────

describe("MeetsPanel", () => {
  it("renders 'No meets yet' when list is empty", () => {
    render(<MeetsPanel meets={[]} todayIso="2025-04-01" />);
    expect(screen.getByText(/no meets yet/i)).toBeInTheDocument();
  });

  it("renders a meet row with name and date range", () => {
    render(<MeetsPanel meets={[testMeet]} todayIso="2025-04-01" />);
    expect(screen.getByText("Spring Invitational")).toBeInTheDocument();
    // Dates render via formatDateRange, never ISO.
    expect(screen.getByText(/Mar 15/)).toBeInTheDocument();
    expect(screen.queryByText(/2025-03-15/)).not.toBeInTheDocument();
  });

  it("links each meet to its detail page", () => {
    render(<MeetsPanel meets={[testMeet]} todayIso="2025-04-01" />);
    const link = screen.getByRole("link", { name: "Spring Invitational" });
    expect(link).toHaveAttribute("href", `/coach/meets/${MEET_ID}`);
  });
});

// ── Swimmer page Times tab ────────────────────────────────────────────────────

describe("Swimmer page Times tab", () => {
  function renderTab(overrides: Partial<React.ComponentProps<typeof TimesTab>> = {}) {
    render(
      <TimesTab
        swimmer={{ id: SWIMMER_ID, firstName: "Alex", sex: "male" }}
        swims={[]}
        personalBests={[]}
        meets={[]}
        timesView={null}
        golfTrends={[]}
        golfFailed={false}
        swimsFailed={false}
        meetsFailed={false}
        {...overrides}
      />,
    );
  }

  it("shows an empty state and the add button with no swims", () => {
    renderTab();
    expect(screen.getByText(/no meet times yet/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add time/i })).toBeInTheDocument();
  });

  it("marks the personal-best swim", () => {
    const slowerBefore = {
      ...testSwim,
      id: "33333333-0000-0000-0000-000000000002",
      swumOn: "2024-11-02",
      timeHundredths: 6010,
      timeString: "1:00.10",
    };
    renderTab({ swims: [testSwim, slowerBefore], personalBests: [testPersonalBest] });
    expect(screen.getAllByText("58.30").length).toBeGreaterThan(0);
    expect(screen.getByText("PB")).toBeInTheDocument();
    expect(screen.getByText(/personal bests/i)).toBeInTheDocument();
  });

  it("doesn't call a first swim a PB", () => {
    renderTab({ swims: [testSwim], personalBests: [testPersonalBest] });
    expect(screen.queryByText("PB")).toBeNull();
  });

  it("doesn't call a tie with the first swim a PB", () => {
    const sameTimeBefore = {
      ...testSwim,
      id: "33333333-0000-0000-0000-000000000002",
      swumOn: "2024-11-02",
    };
    renderTab({ swims: [testSwim, sameTimeBefore], personalBests: [testPersonalBest] });
    expect(screen.queryByText("PB")).toBeNull();
  });

  it("tags DQ swims, never as a best", () => {
    renderTab({
      swims: [{ ...testSwim, isDq: true, timeString: "DQ · 34.12", timeHundredths: 3412 }],
    });
    expect(screen.getByText("DQ")).toBeInTheDocument();
    expect(screen.getByText("34.12")).toBeInTheDocument();
    expect(screen.queryByText(/^PB$/)).toBeNull();
  });

  it("opens the form right away when asked to", () => {
    searchParams.value = "tab=times&add=1";
    renderTab();
    searchParams.value = "";
    expect(screen.getByRole("button", { name: /save time/i })).toBeInTheDocument();
  });
});

// Default idle state for all useActionState calls throughout the test suite.
beforeEach(() => {
  mockUseActionState.mockReturnValue([{ status: "idle" }, vi.fn(), false]);
});

describe("MeetsPanel swim counts", () => {
  it("shows swim count on the meet row", () => {
    render(<MeetsPanel meets={[testMeet]} todayIso="2025-04-01" />);
    expect(screen.getByText("1 swim")).toBeInTheDocument();
  });

  it("shows plural swims when count > 1", () => {
    render(<MeetsPanel meets={[{ ...testMeet, swimCount: 3 }]} todayIso="2025-04-01" />);
    expect(screen.getByText("3 swims")).toBeInTheDocument();
  });

  it("says so when a meet has no swims", () => {
    render(<MeetsPanel meets={[{ ...testMeet, swimCount: 0 }]} todayIso="2025-04-01" />);
    expect(screen.getByText("No times yet")).toBeInTheDocument();
  });
});

// The inline create-meet form moved to its own /coach/meets/new page in
// Phase 3a; its behavior is now covered by the new page's own tests.
// The old inline Add-swim form has been replaced by the pending-list entry
// row; those behavior tests live in meetDetailPending.test.tsx.
