import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  MeetResultEventRow,
  MeetResultsResponse,
  MeetResultSwimmerCard,
} from "@swim-app/shared";

const { mockDelete, mockPush } = vi.hoisted(() => ({
  mockDelete: vi.fn(),
  mockPush: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: vi.fn() }),
}));
vi.mock("@/lib/actions/meets", () => ({
  deleteMeet: mockDelete,
  patchMeetHeader: vi.fn(),
  replaceMeetEntries: vi.fn(),
  loadMeetRoster: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/actions/cutSets", () => ({
  loadCutSets: vi.fn().mockResolvedValue(null),
}));

import CoachMeetDetailContent from "..";

function event(overrides: Partial<MeetResultEventRow>): MeetResultEventRow {
  return {
    swimId: "swim",
    eventDistance: 50,
    eventStroke: "free",
    course: "scy",
    timeHundredths: 4000,
    timeString: "40.00",
    isDq: false,
    pbBeforeTimeHundredths: null,
    pbBeforeTimeString: null,
    isPb: false,
    isFirstSwim: false,
    cutName: null,
    isNewCut: false,
    nextCutName: null,
    nextCutSecondsAway: null,
    ...overrides,
  };
}

function card(
  overrides: Partial<MeetResultSwimmerCard>,
): MeetResultSwimmerCard {
  return {
    swimmerId: "swimmer",
    firstName: "Nina",
    lastName: "Alvarez",
    sex: "female",
    ageGroup: "6-under",
    events: [],
    pbCount: 0,
    newCutCount: 0,
    firstSwimCount: 0,
    dqCount: 0,
    ...overrides,
  };
}

const NINA = card({
  swimmerId: "nina",
  pbCount: 1,
  newCutCount: 1,
  dqCount: 1,
  events: [
    event({
      swimId: "nina-free",
      timeHundredths: 3384,
      pbBeforeTimeHundredths: 3445,
      isPb: true,
      cutName: "AAA",
      isNewCut: true,
      nextCutName: "AAAA",
      nextCutSecondsAway: 1.65,
    }),
    event({
      swimId: "nina-breast",
      eventStroke: "breast",
      timeHundredths: 4510,
      pbBeforeTimeHundredths: 4488,
      cutName: "A",
      nextCutName: "AA",
      nextCutSecondsAway: 1.41,
    }),
    event({
      swimId: "nina-im",
      eventDistance: 100,
      eventStroke: "im",
      timeHundredths: null,
      isDq: true,
    }),
  ],
});
const TIMMY = card({
  swimmerId: "timmy",
  firstName: "Timmy",
  lastName: "Carbajal",
  firstSwimCount: 1,
  events: [
    event({ swimId: "timmy-free", eventDistance: 25, isFirstSwim: true }),
  ],
});
const RESULTS: MeetResultsResponse = {
  meet: {
    id: "meet-1",
    name: "Winter Meet 2",
    startDate: "2026-12-30",
    endDate: "2026-12-30",
    course: "scy",
    standardSetId: "set-1",
    standardSetName: "USA Swimming Motivational",
  },
  summary: {
    pbCount: 1,
    newCutCount: 1,
    firstSwimCount: 1,
    dqCount: 1,
    swimCount: 4,
    swimmerCount: 3,
    enteredCount: 2,
  },
  swimmers: [NINA, TIMMY],
  closestToCut: [
    {
      swimmerId: "nina",
      firstName: "Nina",
      lastName: "Alvarez",
      eventDistance: 50,
      eventStroke: "breast",
      cutName: "AA",
      secondsAway: 1.41,
    },
  ],
};

function cardOf(name: string) {
  return within(screen.getByRole("link", { name }).closest("article")!);
}

function rowOf(eventLabel: string) {
  return within(cardOf("Nina Alvarez").getByText(eventLabel).closest("li")!);
}

beforeEach(() => {
  vi.clearAllMocks();
  mockDelete.mockResolvedValue({ status: "success" });
  HTMLDialogElement.prototype.showModal = function showModal(
    this: HTMLDialogElement,
  ) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

describe("meet detail", () => {
  it("shows the meet, its counts and the two buttons in the header", () => {
    render(<CoachMeetDetailContent results={RESULTS} />);
    expect(
      screen.getByText("Wed, Dec 30, SCY, USA Swimming cuts"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("PBs", { selector: "dt" }).nextSibling,
    ).toHaveTextContent("1");
    expect(
      screen.getByText("New cuts", { selector: "dt" }).nextSibling,
    ).toHaveTextContent("1");
    expect(screen.getByText("First swims").nextSibling).toHaveTextContent("1");
    expect(screen.getByText("Entered").nextSibling).toHaveTextContent("2 of 3");
    expect(screen.getByRole("link", { name: "Enter times" })).toHaveAttribute(
      "href",
      "/coach/meets/meet-1/enter",
    );
  });

  it("gives each swimmer one card with their counts and an edit link", () => {
    render(<CoachMeetDetailContent results={RESULTS} />);
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(cardOf("Nina Alvarez").getByText("1 PB")).toBeInTheDocument();
    expect(cardOf("Nina Alvarez").getByText("Girls 5-6")).toBeInTheDocument();
    expect(cardOf("Nina Alvarez").getByText("1 new cut")).toBeInTheDocument();
    expect(cardOf("Nina Alvarez").queryByText(/first swim/i)).toBeNull();
    expect(
      cardOf("Timmy Carbajal").getByText("1 first swim"),
    ).toBeInTheDocument();
    expect(
      cardOf("Timmy Carbajal").getByText("First swim"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Edit times for Nina Alvarez" }),
    ).toHaveAttribute(
      "href",
      "/coach/meets/meet-1/enter?swimmer=nina&mode=edit",
    );
  });

  it("compares each swim with the best before the meet", () => {
    render(<CoachMeetDetailContent results={RESULTS} />);
    expect(rowOf("50 Free").getByText("PB, 0.61 faster")).toBeInTheDocument();
    expect(rowOf("50 Free").getByText("New AAA cut")).toBeInTheDocument();
    expect(rowOf("50 Free").getByText("1.65 to AAAA")).toBeInTheDocument();
    expect(rowOf("50 Breast").getByText("0.22 slower")).toBeInTheDocument();
    expect(rowOf("50 Breast").getByText("A")).toBeInTheDocument();
  });

  it("shows only DQ for a DQ, with no cut or next cut", () => {
    render(<CoachMeetDetailContent results={RESULTS} />);
    expect(rowOf("100 IM").getAllByText("DQ")).toHaveLength(2);
    expect(rowOf("100 IM").queryByText("Next cut")).toBeNull();
    expect(rowOf("100 IM").queryByText("No cut")).toBeNull();
  });

  it("lists new cuts and the closest cuts from this meet", () => {
    render(<CoachMeetDetailContent results={RESULTS} />);
    const highlights = within(
      screen.getByRole("complementary", { name: "Meet highlights" }),
    );
    expect(highlights.getByText("New AAA cut")).toBeInTheDocument();
    expect(highlights.getByText("1.41 to AA")).toBeInTheDocument();
    expect(screen.queryByText(/focus before the next meet$/i)).toBeNull();
  });

  it("filters by result and by name", async () => {
    const user = userEvent.setup();
    render(<CoachMeetDetailContent results={RESULTS} />);
    expect(screen.getByRole("button", { name: "All 2" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(screen.getByRole("button", { name: "DQ" }));
    expect(screen.getAllByRole("article")).toHaveLength(1);
    expect(screen.queryByRole("link", { name: "Timmy Carbajal" })).toBeNull();

    await user.type(
      screen.getByRole("searchbox", { name: "Search swimmers" }),
      "timmy",
    );
    expect(screen.getByText('No swimmers match "timmy".')).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "All 2" }));
    expect(
      screen.getByRole("link", { name: "Timmy Carbajal" }),
    ).toBeInTheDocument();
  });

  it("deletes from the edit dialog only after confirming, then leaves the page", async () => {
    const user = userEvent.setup();
    render(<CoachMeetDetailContent results={RESULTS} />);
    await user.click(screen.getByRole("button", { name: "Edit meet" }));
    await user.click(screen.getByRole("button", { name: "Delete meet" }));
    expect(mockDelete).not.toHaveBeenCalled();
    expect(screen.getByText(/its 4 recorded swims/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/coach/meets"));
  });

  it("invites the coach to enter times when there are none", () => {
    render(
      <CoachMeetDetailContent
        results={{
          ...RESULTS,
          swimmers: [],
          closestToCut: [],
          summary: { ...RESULTS.summary, newCutCount: 0 },
        }}
      />,
    );
    expect(screen.getByText(/No times saved yet/)).toBeInTheDocument();
    expect(screen.queryByRole("complementary")).toBeNull();
  });
});
