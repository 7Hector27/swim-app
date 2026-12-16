import { vi, describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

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
const CAT_ID = "00000000-0000-0000-bbbb-000000000001";
const SKILL_ID = "00000000-0000-0000-cccc-000000000001";

const TEST_CATEGORIES = [
  {
    id: CAT_ID,
    slug: "freestyle",
    name: "Freestyle",
    sortOrder: 1,
    skills: [
      {
        id: SKILL_ID,
        slug: "flutter-kick",
        name: "Flutter Kick",
        type: "rubric" as const,
        unit: null,
        stroke: null,
        ratedPerSide: false,
        notLegalAllowed: false,
        parentSkillId: null,
        sortOrder: 1,
        faultTags: [],
        descriptors: [],
      },
    ],
  },
];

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

const TEST_GRADES: Record<string, number | "not_legal" | "no_concept"> = {
  "flutter-kick": 3,
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("CoachSwimmerDetailContent", () => {
  it("renders the Evaluate link pointing to the evaluate route", () => {
    render(
      <CoachSwimmerDetailContent
        swimmer={TEST_SWIMMER}
        grades={{}}
        startGrades={{}}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
        golfScoreTrends={[]}
      />,
    );
    const link = screen.getByRole("link", { name: /evaluate alex/i });
    expect(link).toHaveAttribute(
      "href",
      `/coach/swimmers/${SWIMMER_ID}/evaluate`,
    );
  });

  it("shows current levels grade for a rated skill", () => {
    render(
      <CoachSwimmerDetailContent
        swimmer={TEST_SWIMMER}
        grades={TEST_GRADES}
        startGrades={{}}
        coachingPriorities={[]}
        categories={TEST_CATEGORIES}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
        golfScoreTrends={[]}
      />,
    );
    // Current levels lives on its own tab in the new layout. Switch to it
    // before asserting the grade is on-screen.
    fireEvent.click(screen.getByRole("tab", { name: /current levels/i }));
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it('shows "Household" heading instead of "Guardians"', () => {
    render(
      <CoachSwimmerDetailContent
        swimmer={TEST_SWIMMER}
        grades={{}}
        startGrades={{}}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
        golfScoreTrends={[]}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Household" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Guardians" })).toBeNull();
  });

  it("passes swimmerId to SwimmerSkillsHistory", () => {
    render(
      <CoachSwimmerDetailContent
        swimmer={TEST_SWIMMER}
        grades={TEST_GRADES}
        startGrades={{}}
        coachingPriorities={[]}
        categories={TEST_CATEGORIES}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
        golfScoreTrends={[]}
      />,
    );
    fireEvent.click(screen.getByRole("tab", { name: /current levels/i }));
    const history = screen.getByTestId("skills-history");
    expect(history).toHaveAttribute("data-swimmer-id", SWIMMER_ID);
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
        grades={{}}
        startGrades={{}}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
        golfScoreTrends={[]}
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
        grades={{}}
        startGrades={{}}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
        golfScoreTrends={[]}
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
        grades={{}}
        startGrades={{}}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
        golfScoreTrends={[]}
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
        grades={{}}
        startGrades={{}}
        coachingPriorities={[]}
        categories={[]}
        timelineItems={[]}
        swims={[]}
        personalBests={[]}
        meets={[]}
        drafts={[]}
        golfScoreTrends={[]}
      />,
    );
    expect(screen.queryByRole("region", { name: /drafts/i })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
