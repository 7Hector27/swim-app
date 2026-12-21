import { vi, describe, it, expect } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("@/components/SiteNav", () => ({ default: () => <nav /> }));
vi.mock("@/components/AddNoteForm", () => ({ default: () => <div data-testid="add-note-form" /> }));
vi.mock("@/content/CoachSwimmerDetailContent/HidePublicButton", () => ({
  default: () => <button>Hide</button>,
}));
vi.mock("@/content/CoachSwimmerDetailContent/SwimmerSkillsHistory", () => ({
  default: (props: { swimmerId: string }) => (
    <div data-testid="skills-history" data-swimmer-id={props.swimmerId} />
  ),
}));
vi.mock("@/content/CoachSwimmerDetailContent/SwimmerTimeline", () => ({
  default: (props: { swimmerId: string }) => (
    <div data-testid="swimmer-timeline" data-swimmer-id={props.swimmerId} />
  ),
}));

import CoachSwimmerDetailContent from "../content/CoachSwimmerDetailContent/CoachSwimmerDetailContent";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const SWIMMER_ID = "00000000-0000-0000-aaaa-000000000001";

const TEST_SWIMMER = {
  id: SWIMMER_ID,
  firstName: "Alex",
  lastName: "Smith",
  age: 12,
  sex: "male" as const,
  isPublic: false,
  birthDate: "2013-01-01",
  householdId: "00000000-0000-0000-0000-000000000ff0",
  currentLeagues: [],
  clubs: [],
  members: [{ fullName: "Jane Smith", phone: "555-1234" }],
  memberNames: ["Jane Smith"],
  lastLesson: null,
  householdName: "Smith",
  birthMonthYear: "2013-01",
  homePool: null,
  lastEvaluatedAt: null,
  nextLesson: null,
  createdAt: "2024-01-01T00:00:00Z",
  updatedAt: "2024-01-01T00:00:00Z",
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("CoachSwimmerDetailContent", () => {
  it("renders the Evaluate link pointing to the evaluate route", () => {
    render(
      <CoachSwimmerDetailContent
        swimmer={TEST_SWIMMER}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
      />,
    );
    const link = screen.getByRole("link", { name: /evaluate alex/i });
    expect(link).toHaveAttribute(
      "href",
      `/coach/swimmers/${SWIMMER_ID}/evaluate`,
    );
  });

  it("surfaces the Household contacts under the Details card (never 'Guardians')", () => {
    render(
      <CoachSwimmerDetailContent
        swimmer={TEST_SWIMMER}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
      />,
    );
    // Household + Clubs are merged into a single "Details" card on the left
    // rail; the guardian name still renders inside it, and "Guardians" (the
    // pre-rework label) must never resurface.
    const details = screen.getByRole("region", { name: /details/i });
    expect(within(details).getByText("Household")).toBeInTheDocument();
    expect(within(details).getByText("Jane Smith")).toBeInTheDocument();
    expect(screen.queryByText("Guardians")).toBeNull();
  });

  it("renders the resolved club name, not the club id", () => {
    const CLUB_ID = "00000000-0000-0000-dddd-000000000001";
    render(
      <CoachSwimmerDetailContent
        swimmer={{
          ...TEST_SWIMMER,
          clubs: [
            {
              id: "00000000-0000-0000-eeee-000000000001",
              swimmerId: SWIMMER_ID,
              clubId: CLUB_ID,
              clubName: "Terrapins",
              otherClubName: null,
              createdAt: "2024-01-01T00:00:00Z",
              updatedAt: "2024-01-01T00:00:00Z",
            },
          ],
        }}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
      />,
    );
    expect(screen.getByText("Terrapins")).toBeInTheDocument();
    expect(screen.queryByText(CLUB_ID)).toBeNull();
  });

  it("renders otherClubName when provided", () => {
    render(
      <CoachSwimmerDetailContent
        swimmer={{
          ...TEST_SWIMMER,
          clubs: [
            {
              id: "00000000-0000-0000-eeee-000000000002",
              swimmerId: SWIMMER_ID,
              clubId: null,
              clubName: null,
              otherClubName: "Backyard Pool Crew",
              createdAt: "2024-01-01T00:00:00Z",
              updatedAt: "2024-01-01T00:00:00Z",
            },
          ],
        }}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
      />,
    );
    expect(screen.getByText("Backyard Pool Crew")).toBeInTheDocument();
  });
});

// The audit's drafts rule: a failed drafts fetch must never collapse to
// "no drafts," or Jason starts a second evaluation on top of one that's
// in-progress server-side. The draftsResult is not a dedicated prop — we
// surface the failure through the `sectionFailures.drafts` flag so the
// right-rail slot renders an inline error instead of hiding the section.
describe("CoachSwimmerDetailContent — drafts failure", () => {
  it("renders an inline error (not an empty slot) when drafts failed to load", () => {
    render(
      <CoachSwimmerDetailContent
        swimmer={TEST_SWIMMER}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
        sectionFailures={{ drafts: true }}
      />,
    );
    const draftsRegion = screen.getByRole("region", { name: /drafts/i });
    expect(draftsRegion).toBeInTheDocument();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/couldn't load drafts/i);
    // Must not render any Resume-draft button.
    expect(screen.queryByRole("link", { name: /resume/i })).toBeNull();
  });

  it("renders nothing in the drafts slot when drafts is empty and the fetch did succeed", () => {
    render(
      <CoachSwimmerDetailContent
        swimmer={TEST_SWIMMER}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
      />,
    );
    expect(screen.queryByRole("region", { name: /drafts/i })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("CoachSwimmerDetailContent — Best times tab DQ display", () => {
  // Server sets `timeString` to "DQ" or "DQ · 34.12" for DQ swims; the tab
  // must render it verbatim so coaches don't confuse DQ with an outlier time.
  it("renders DQ swims as 'DQ' or 'DQ · 34.12' in the Best times tab list", () => {
    const dqNoTime = {
      id: "swim-dq-1",
      swimmerId: SWIMMER_ID,
      swimType: "meet" as const,
      meetId: "meet-1",
      meetName: "Spring Invite",
      meetStartDate: "2025-06-01",
      eventDistance: 100,
      eventStroke: "free" as const,
      course: "scy" as const,
      timeHundredths: null,
      timeString: "DQ",
      isDq: true,
      swumOn: "2025-06-01",
      createdAt: "2025-06-01T00:00:00Z",
    };
    const dqWithTime = {
      ...dqNoTime,
      id: "swim-dq-2",
      eventDistance: 50,
      timeHundredths: 3412,
      timeString: "DQ · 34.12",
    };

    render(
      <CoachSwimmerDetailContent
        swimmer={TEST_SWIMMER}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[dqNoTime, dqWithTime]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
      />,
    );

    // Switch to the Times tab (tab label; the section heading inside is
    // still "Best times").
    const timesTab = screen.getByRole("tab", { name: /^times$/i });
    fireEvent.click(timesTab);

    expect(screen.getByText("DQ")).toBeInTheDocument();
    expect(screen.getByText("DQ · 34.12")).toBeInTheDocument();
    // Neither DQ row should carry a PB badge — the server excludes DQs from
    // personalBests, and nothing else here should synthesize one.
    expect(screen.queryByText(/^PB$/)).toBeNull();
  });
});

describe("CoachSwimmerDetailContent — initialTab deep link", () => {
  // Driven by ?tab=times from the /coach/meets Times tab. The default
  // lands on Evaluations; the Times board should open the Times tab
  // directly so the coach sees the thing they tapped on.
  it("renders with the Times tab selected when initialTab=times", () => {
    render(
      <CoachSwimmerDetailContent
        swimmer={TEST_SWIMMER}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
        initialTab="times"
      />,
    );
    expect(screen.getByRole("tab", { name: /^times$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("heading", { name: "Best times" })).toBeInTheDocument();
  });

  it("falls back to the Evaluations tab when no initialTab is provided", () => {
    render(
      <CoachSwimmerDetailContent
        swimmer={TEST_SWIMMER}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
      />,
    );
    expect(screen.getByRole("tab", { name: /^evaluations$/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});
