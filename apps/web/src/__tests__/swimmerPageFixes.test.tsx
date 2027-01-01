// Swimmer page behavior that used to be wrong: minus signs on cuts, a blank
// meet history, hidden start parts, failed loads that looked like no data, and
// a switcher the keyboard couldn't use.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type {
  ParentScoreHistoryResponse,
  ParentSwimmer,
  ParentSwimmerProgressResponse,
  StartProgress,
  TimesViewEventCard,
  TimesViewHistoryRow,
  TimesViewResponse,
} from "@swim-app/shared";

const { mockPush } = vi.hoisted(() => ({ mockPush: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: vi.fn() }),
}));

import { wrapPartName } from "../content/SwimmerPageContent/StartDrawing";
import SwimmerSwitcher from "../content/SwimmerPageContent/SwimmerSwitcher";
import OverviewEmpty from "../content/SwimmerPageContent/empty/OverviewEmpty";
import OverviewPanel from "../content/SwimmerPageContent/panels/OverviewPanel";
import SkillsPanel from "../content/SwimmerPageContent/panels/SkillsPanel";
import StartsPanel from "../content/SwimmerPageContent/panels/StartsPanel";
import TimesPanel from "../content/SwimmerPageContent/panels/TimesPanel";

const SWIMMER: ParentSwimmer = {
  id: "aaaa0000-0000-0000-0000-000000000001",
  firstName: "Diego",
  lastName: "Rivera",
  birthDate: "2015-01-01",
  sex: "male",
  isPublic: false,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
  clubs: [],
  currentLeagues: [],
};
const SIBLING: ParentSwimmer = {
  ...SWIMMER,
  id: "aaaa0000-0000-0000-0000-000000000002",
  firstName: "Lucia",
};
const SET_ID = "bbbb0000-0000-0000-0000-000000000001";

const PROGRESS: ParentSwimmerProgressResponse = {
  skills: [],
  startProgress: [],
  headPositionOverall: null,
  coachingPriorities: [],
  latestCoachingPriority: null,
};

function swims(count: number, bestHundredths: number): TimesViewHistoryRow[] {
  return Array.from({ length: count }, (_swim, index) => ({
    swimId: `${bestHundredths}-${index}`,
    meetId: null,
    meetName: `Meet ${index + 1}`,
    swumOn: `2026-11-${String(28 - index).padStart(2, "0")}`,
    timeHundredths: bestHundredths + index * 10,
    timeString: ((bestHundredths + index * 10) / 100).toFixed(2),
    isDq: false,
    isPb: false,
    newCutLabel: null,
  }));
}

function event(
  distance: number,
  count: number,
  bestHundredths: number,
  cuts: Array<[string, number]>,
): TimesViewEventCard {
  const ladder = cuts.map(([levelName, cutHundredths]) => ({
    levelName,
    cutHundredths,
    cutString: (cutHundredths / 100).toFixed(2),
  }));
  return {
    eventDistance: distance,
    eventStroke: "free",
    course: "scy",
    bestTimeHundredths: bestHundredths,
    bestTimeString: (bestHundredths / 100).toFixed(2),
    bestMeetId: null,
    bestMeetName: "Meet 1",
    bestSwumOn: "2026-11-28",
    perSet: [
      {
        setId: SET_ID,
        setKind: "levels",
        hasCut: true,
        reachedLevelName: null,
        nextLevelName: null,
        nextLevelCutHundredths: null,
        nextLevelCutString: null,
        previousLevelCutHundredths: null,
        previousLevelCutString: null,
        secondsAwayToNext: null,
        progressPercent: null,
        qualifiedLevelName: null,
        qualifiedCutHundredths: null,
        qualifiedCutString: null,
        secondsAwayToQualify: null,
        ladder,
        chartCutLines: ladder,
      },
    ],
    history: swims(count, bestHundredths),
  };
}

function timesView(events: TimesViewEventCard[]): TimesViewResponse {
  return {
    swimmer: {
      id: SWIMMER.id,
      firstName: SWIMMER.firstName,
      lastName: SWIMMER.lastName,
      sex: SWIMMER.sex,
      ageTodayLabel: "11-12",
    },
    defaultCourse: "scy",
    courses: [
      {
        course: "scy",
        swimCount: 1,
        sets: [
          {
            id: SET_ID,
            key: "usa-swimming",
            name: "USA Swimming",
            kind: "levels",
            validFrom: "2024-09-01",
            validTo: "2028-08-31",
            ageGroupKey: "11-12",
            ageGroupLabel: "Boys 11-12",
            agingUp: null,
          },
        ],
        events,
        // The server names only the closest few events here.
        focusEvents: [],
      },
    ],
  };
}

function renderTimes(events: TimesViewEventCard[]) {
  return render(
    <TimesPanel
      swimmer={SWIMMER}
      timesView={{ ok: true, data: timesView(events) }}
      golfScore={{ ok: false }}
    />,
  );
}

describe("Times tab", () => {
  it("shows the time still to go without a minus sign", () => {
    const { container } = renderTimes([event(50, 1, 3744, [["B", 3709]])]);
    expect(screen.getByText("0.35 s to go")).toBeInTheDocument();
    expect(container.textContent).not.toContain("-0.35");
  });

  it("shows the next cut for every event, not only the closest few", () => {
    renderTimes([event(50, 2, 3802, [["B", 3849], ["BB", 3559]])]);
    expect(screen.getByText("To BB cut")).toBeInTheDocument();
    expect(screen.getByText("2.43 s")).toBeInTheDocument();
  });

  it("goes back to the first page of meet history when the event changes", () => {
    renderTimes([event(50, 8, 3122, []), event(100, 4, 7045, [])]);
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("6 to 8 of 8 swims")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "100 Free" }));
    expect(screen.getByText("1:10.45", { selector: "b" })).toBeInTheDocument();
  });

  it("says the times couldn't load instead of that there are none", () => {
    render(
      <TimesPanel swimmer={SWIMMER} timesView={{ ok: false }} golfScore={{ ok: false }} />,
    );
    expect(screen.getByRole("heading", { name: /couldn.t load Diego.s times/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText(/first race/)).not.toBeInTheDocument();
  });
});

const PART_NAMES = ["Reaction", "Acceleration / force", "Height", "Distance", "Head-arm-hand alignment on entry", "Leg and feet position on entry"];

function trackStart(gradedParts: number, grade: StartProgress["grade"]): StartProgress {
  return {
    slug: "track-start",
    name: "Track start",
    grade,
    components: PART_NAMES.map((name, index) => ({
      slug: `part-${index}`,
      name,
      current:
        index < gradedParts
          ? {
              grade: 3,
              notLegal: false,
              noConcept: false,
              capacityValue: null,
              capacityUnit: null,
              measurementValue: null,
              measurementUnit: null,
            }
          : null,
    })),
  };
}

describe("Starts tab", () => {
  it("shows all six parts", () => {
    render(
      <StartsPanel
        swimmer={SWIMMER}
        progress={{ ...PROGRESS, startProgress: [trackStart(6, { status: "graded", grade: 3 })] }}
      />,
    );
    const list = screen.getAllByRole("list")[0]!;
    for (const name of PART_NAMES) expect(within(list).getByText(name)).toBeInTheDocument();
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain(
      "Leg and feet position on entry: Competent",
    );
  });

  it("shows the grades of a start that is only partly graded", () => {
    render(
      <StartsPanel
        swimmer={SWIMMER}
        progress={{
          ...PROGRESS,
          startProgress: [trackStart(3, { status: "in_progress", missing: ["part-3"] })],
        }}
      />,
    );
    expect(screen.getAllByText(/3 of 6 parts graded/).length).toBeGreaterThan(0);
    expect(screen.queryByText("Not started")).not.toBeInTheDocument();
  });

  it("keeps long part names whole when they wrap", () => {
    expect(wrapPartName("Head-arm-hand alignment on entry").join(" ")).toBe(
      "Head-arm-hand alignment on entry",
    );
  });
});

const EMPTY_COUNTS = { level1: 0, level2: 0, level3: 0, level4: 0, level5: 0, notLegal: 0, noConcept: 0 };

function history(movedUp: number): ParentScoreHistoryResponse {
  return {
    points: [
      {
        sessionDate: "2026-12-15",
        headPositionOverall: null,
        categoryRollups: [],
        screenGroupRollups: [],
        starts: [],
        counts: { ...EMPTY_COUNTS, level3: 11, level5: 1 },
        totalLevelsGained: 0,
        skillsMastered: 0,
        skillsLearned: 0,
      },
    ],
    recentChanges: [],
    milestones: [],
    measurements: [],
    seasonSummary: {
      startDate: "2026-10-13",
      startDateLabel: "October",
      skillsMovedUpCount: movedUp,
      skillsFirstRatedCount: 0,
    },
  };
}

function renderOverview(scoreHistory: { ok: true; data: ParentScoreHistoryResponse } | { ok: false }) {
  return render(
    <OverviewPanel
      swimmer={SWIMMER}
      progress={PROGRESS}
      scoreHistory={scoreHistory}
      skillsRated={{ rated: 16, total: 121 }}
      canBook
      nextLessonLabel={null}
      hasHadLesson={false}
    />,
  );
}

describe("Overview tab", () => {
  it("names a 3 Competent, counts one skill as one, and never says season", () => {
    const { container } = renderOverview({ ok: true, data: history(1) });
    expect(screen.getByText("Competent 11")).toBeInTheDocument();
    expect(container.textContent).toContain("skill moved up");
    expect(container.textContent).toContain("16 of 121 skills rated");
    expect(container.textContent).not.toMatch(/season/i);
  });

  it("says progress couldn't load instead of showing no evaluations", () => {
    const { container } = renderOverview({ ok: false });
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/0 evaluations|first evaluation/);
  });

  it("offers a first lesson only to someone who can book and hasn't", () => {
    const { rerender } = render(
      <OverviewEmpty swimmerId="swimmer-1" swimmerFirstName="Mateo" canBook nextLessonLabel={null} hasHadLesson={false} />,
    );
    expect(screen.getByRole("link", { name: /Book Mateo.s first lesson/ })).toHaveAttribute(
      "href",
      "/dashboard/book?swimmer=swimmer-1",
    );
    rerender(
      <OverviewEmpty swimmerId="swimmer-1" swimmerFirstName="Mateo" canBook={false} nextLessonLabel={null} hasHadLesson={false} />,
    );
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    rerender(
      <OverviewEmpty swimmerId="swimmer-1" swimmerFirstName="Mateo" canBook nextLessonLabel="Thu, Jan 28" hasHadLesson={false} />,
    );
    expect(screen.getByText(/next lesson is on Thu, Jan 28/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See lessons" })).toBeInTheDocument();
    // Lessons didn't load, so it can't say this would be the first.
    rerender(
      <OverviewEmpty swimmerId="swimmer-1" swimmerFirstName="Mateo" canBook nextLessonLabel={null} hasHadLesson={null} />,
    );
    expect(screen.queryByText(/first lesson/)).not.toBeInTheDocument();
  });

  it("shows the weaker side's grade for a skill rated per side", () => {
    const level = (grade: number) => ({
      grade,
      notLegal: false,
      noConcept: false,
      capacityValue: null,
      capacityUnit: null,
      measurementValue: null,
      measurementUnit: null,
    });
    render(
      <OverviewPanel
        swimmer={SWIMMER}
        progress={{
          ...PROGRESS,
          skills: [
            {
              skillId: "id",
              slug: "breathing",
              name: "Breathing",
              categoryId: "id",
              categoryName: "Freestyle",
              type: "rubric",
              unit: null,
              ratedPerSide: true,
              parentSkillId: null,
              current: null,
              currentLeft: level(3),
              currentRight: level(2),
              history: [],
            },
          ],
          coachingPriorities: [{ targetSlug: "breathing", targetName: "Breathing", chain: [] }],
        }}
        scoreHistory={{ ok: true, data: history(1) }}
        skillsRated={null}
        canBook
        nextLessonLabel={null}
        hasHadLesson
      />,
    );
    expect(screen.getByText("Developing · 2 of 5")).toBeInTheDocument();
  });
});

describe("Skills tab", () => {
  it("says skills couldn't load instead of showing none rated", () => {
    render(
      <SkillsPanel
        swimmer={SWIMMER}
        progress={PROGRESS}
        scoreHistory={{ ok: false }}
        categories={{ ok: false }}
        timesView={{ ok: false }}
        skillsRated={null}
      />,
    );
    expect(screen.getByRole("heading", { name: /couldn.t load Diego.s skills/ })).toBeInTheDocument();
  });
});

describe("Times chart", () => {
  it("marks one personal best in the table too", () => {
    const card = event(50, 3, 3122, []);
    renderTimes([{ ...card, history: card.history.map((row) => ({ ...row, isPb: true })) }]);
    fireEvent.click(screen.getByRole("button", { name: "Show as table" }));
    expect(within(screen.getByRole("table")).getAllByText("PB")).toHaveLength(1);
  });
});

describe("SwimmerSwitcher", () => {
  beforeEach(() => mockPush.mockReset());

  function open() {
    render(<SwimmerSwitcher current={SWIMMER} siblings={[SIBLING]} activeTab="times" />);
    fireEvent.keyDown(screen.getByRole("button"), { key: "Enter" });
    return screen.getByRole("listbox");
  }

  it("moves focus into the list, and Escape closes it and returns focus", () => {
    const list = open();
    expect(list).toHaveFocus();
    fireEvent.keyDown(list, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button")).toHaveFocus();
  });

  it("closes when focus leaves the list", () => {
    fireEvent.blur(open());
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("picks a sibling with the arrows and keeps the open tab", () => {
    const list = open();
    fireEvent.keyDown(list, { key: "ArrowDown" });
    fireEvent.keyDown(list, { key: "Enter" });
    expect(mockPush).toHaveBeenCalledWith(`/dashboard/swimmers/${SIBLING.id}?tab=times`);
  });
});
