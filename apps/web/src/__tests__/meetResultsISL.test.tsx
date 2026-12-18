import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import type { MeetResultsResponse } from "@swim-app/shared";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/content/CoachMeetDetailContent/MeetEditPanel", () => ({
  default: () => <div data-testid="meet-edit-panel" />,
}));

import CoachMeetDetailContent from "../content/CoachMeetDetailContent/CoachMeetDetailContent";

const MEET_ID = "11111111-0000-0000-0000-000000000001";
const SWIMMER_ID = "22222222-0000-0000-0000-000000000001";
const SWIM_ID = "33333333-0000-0000-0000-000000000001";
const STANDARD_SET_ID = "44444444-0000-0000-0000-000000000001";

// An ISL (qualifying) set result: 9-10 girl, 50 Free SCY, swam 40.00 against
// a 41.00 ISL Champs cut — 1.00 s away. Server has already composed
// `secondsAwayToQualify: 1` and `qualifiedLevelName: null`, plus a focus
// event line summarising the same gap for the card footer.
const ISL_RESULTS: MeetResultsResponse = {
  meet: {
    id: MEET_ID,
    name: "ISL Fall Classic",
    startDate: "2025-11-01",
    endDate: "2025-11-01",
    course: "scy",
    standardSetId: STANDARD_SET_ID,
    standardSetName: "ISL Champs",
    standardSetKind: "qualifying",
    canChangeCourse: false,
    hasSwims: true,
  },
  summary: {
    pbCount: 0,
    newCutCount: 0,
    swimmersMovedUp: 0,
    swimmersStillToEnter: 0,
    swimmersWithResults: 1,
  },
  swimmers: [
    {
      swimmerId: SWIMMER_ID,
      firstName: "Riley",
      lastName: "Nguyen",
      ageGroupLabel: "Girls 9-10",
      events: [
        {
          swimId: SWIM_ID,
          eventDistance: 50,
          eventStroke: "free",
          course: "scy",
          timeHundredths: 4000,
          timeString: "40.00",
          isDq: false,
          pbBeforeTimeHundredths: null,
          pbBeforeTimeString: null,
          isPbAtThisMeet: true,
          hasCutForEvent: true,
          reachedLevelName: null,
          isNewLevelAtThisMeet: false,
          nextLevelName: null,
          nextLevelSecondsAway: null,
          qualifiedLevelName: null,
          isNewlyQualifiedAtThisMeet: false,
          secondsAwayToQualify: 1,
        },
      ],
      focusEvents: [
        {
          eventDistance: 50,
          eventStroke: "free",
          course: "scy",
          levelName: "ISL Champs",
          secondsAway: 1,
          percentAway: 2.5,
        },
      ],
      hasPbAtThisMeet: true,
      hasNewCutAtThisMeet: false,
    },
  ],
  stillToEnter: [],
};

describe("CoachMeetDetailContent — qualifying (ISL) rendering", () => {
  it("shows '1.00 s to ISL Champs' in the swimmer's Focus line", () => {
    render(
      <CoachMeetDetailContent
        results={ISL_RESULTS}
        swimmers={[]}
        standardSets={[]}
        entrySwimmerIds={[SWIMMER_ID]}
      />,
    );

    const focus = screen.getByText(/Focus before the next meet/i);
    expect(focus).toBeInTheDocument();
    // Focus body sits next to the heading in the same card footer.
    expect(
      screen.getByText(/50 Free: 1\.00 s to ISL Champs/i),
    ).toBeInTheDocument();
  });

  it("drops the qualifying badge in favour of the chip when not yet qualified", () => {
    render(
      <CoachMeetDetailContent
        results={ISL_RESULTS}
        swimmers={[]}
        standardSets={[]}
        entrySwimmerIds={[SWIMMER_ID]}
      />,
    );
    // The old 'Not yet' badge and the duplicate 'ISL Champs' badge must not
    // appear — only the "1.00 s to ISL Champs" chip is on the row.
    expect(screen.queryByText("Not yet")).toBeNull();
    expect(screen.queryByText("ISL Champs qualified")).toBeNull();
    const chips = screen.getAllByText(/ISL Champs/);
    // One mention in the inline chip + one in the focus line — never a badge.
    expect(chips.length).toBeGreaterThanOrEqual(2);
  });

  it("shows 'No ISL Champs cut for X' when the set has no cut for the event + bracket", () => {
    const withGap: MeetResultsResponse = {
      ...ISL_RESULTS,
      swimmers: [
        {
          ...ISL_RESULTS.swimmers[0]!,
          ageGroupLabel: "Girls 5-6",
          events: [
            {
              ...ISL_RESULTS.swimmers[0]!.events[0]!,
              eventDistance: 100,
              hasCutForEvent: false,
              secondsAwayToQualify: null,
            },
          ],
          focusEvents: [],
        },
      ],
    };
    render(
      <CoachMeetDetailContent
        results={withGap}
        swimmers={[]}
        standardSets={[]}
        entrySwimmerIds={[SWIMMER_ID]}
      />,
    );
    expect(screen.getByText("No ISL Champs cut for 5-6")).toBeInTheDocument();
    expect(screen.queryByText("Not yet")).toBeNull();
  });

  it("renders a visible Edit button linking to enter-times for that swimmer", () => {
    render(
      <CoachMeetDetailContent
        results={ISL_RESULTS}
        swimmers={[]}
        standardSets={[]}
        entrySwimmerIds={[SWIMMER_ID]}
      />,
    );
    const edit = screen.getByRole("link", { name: /^edit$/i });
    expect(edit).toHaveAttribute(
      "href",
      `/coach/meets/${MEET_ID}/enter?swimmer=${SWIMMER_ID}&mode=edit`,
    );
  });
});
