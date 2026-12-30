import { fireEvent, render, screen, within } from "@testing-library/react";
import type { AchievementsResponse, CutGoal, EarnedAchievement } from "@swim-app/shared";
import { describe, expect, it } from "vitest";

import AchievementsTab from "../content/CoachSwimmerDetailContent/achievements/AchievementsTab";

const FREE = { eventDistance: 25, eventStroke: "free", course: "scy" } as const;
const BACK = { ...FREE, eventStroke: "back" } as const;

const FIRST_A_CUT: CutGoal = {
  type: "cut",
  progress: 0.5,
  setKind: "levels",
  setName: "USA Swimming",
  levelName: "A",
  isFirst: true,
  event: FREE,
  bestHundredths: 2184,
  cutHundredths: 2139,
  secondsToGo: 0.45,
  previous: { levelName: "BB", cutHundredths: 2229 },
};

const EARNED: EarnedAchievement[] = [
  {
    type: "skill_level",
    earnedOn: "2026-12-16",
    skillName: "Core stability",
    parentName: null,
    level: 4,
    levelLabel: "Advanced",
    fromLabel: "Developing",
    groupName: "Fundamentals",
  },
  {
    type: "personal_bests",
    earnedOn: "2026-12-06",
    meetName: "Winter Classic",
    events: [FREE, BACK],
  },
  {
    type: "first_cut",
    earnedOn: "2026-12-06",
    levelName: "BB",
    event: FREE,
    timeHundredths: 2184,
    meetName: "Winter Classic",
  },
  {
    type: "qualifying_time",
    earnedOn: "2026-12-06",
    levelName: "ISL Champs",
    events: [BACK],
    meetName: "Winter Classic",
  },
  { type: "lessons", earnedOn: "2026-11-01", count: 10 },
  { type: "first_evaluation", earnedOn: "2025-10-20", groupName: "Water confidence" },
];

const ACHIEVEMENTS: AchievementsResponse = {
  closest: FIRST_A_CUT,
  upNext: [
    {
      type: "legal_start",
      progress: 5 / 6,
      startName: "Backstroke start",
      legalCount: 5,
      partCount: 6,
      remaining: ["Hands"],
    },
    {
      type: "group_level",
      progress: 3 / 8,
      groupName: "Fundamentals",
      levelLabel: "Competent",
      reachedCount: 3,
      skillCount: 8,
      remaining: ["Streamline", "Breath control", "Kick", "Posture", "Float"],
    },
    { ...FIRST_A_CUT, levelName: "BB", isFirst: false, event: BACK, progress: 0.2 },
    { type: "lessons", progress: 0.4, count: 10, target: 25 },
  ],
  earned: EARNED,
};

function renderTab(overrides: Partial<AchievementsResponse> = {}, sex: "male" | "female" = "male") {
  render(
    <AchievementsTab
      swimmer={{ firstName: "Timmy", sex }}
      achievements={{ ...ACHIEVEMENTS, ...overrides }}
      today="2026-12-30"
    />,
  );
}

describe("AchievementsTab", () => {
  it("leads with the closest cut, the seconds to go and the times either side", () => {
    renderTab();
    const hero = within(screen.getByRole("region", { name: "His first A cut" }));
    expect(hero.getByText("25 Free, short course yards")).toBeInTheDocument();
    expect(hero.getByText("0.45s")).toBeInTheDocument();
    expect(hero.getByText("to go at his next meet")).toBeInTheDocument();
    expect(hero.getByText("BB 22.29")).toBeInTheDocument();
    expect(hero.getByText("PB 21.84")).toBeInTheDocument();
    expect(hero.getByText("A 21.39")).toBeInTheDocument();
  });

  it("says what is left for each goal", () => {
    renderTab({}, "female");
    const upNext = within(screen.getByRole("region", { name: "Up next" }));
    expect(
      upNext.getByText(
        "Closest first. Use these on deck to tell her what she is working toward.",
      ),
    ).toBeInTheDocument();
    expect(upNext.getByText("A legal backstroke start")).toBeInTheDocument();
    expect(upNext.getByText("1 part left")).toBeInTheDocument();
    expect(
      upNext.getByText(
        "3 of 8 skills there. Still to go: Streamline, Breath control, Kick and 2 more.",
      ),
    ).toBeInTheDocument();
    expect(upNext.getByText("BB cut in 25 Back")).toBeInTheDocument();
    expect(upNext.getByText("0.45s to go")).toBeInTheDocument();
    expect(upNext.getByText("Her 25th lesson")).toBeInTheDocument();
  });

  it("lists five earned, then all of them, with the year once it isn't this one", () => {
    renderTab();
    const earned = within(screen.getByRole("region", { name: "Earned" }));
    expect(earned.getByText("Core stability reached Advanced")).toBeInTheDocument();
    expect(earned.getByText("Up from Developing in his Fundamentals evaluation")).toBeInTheDocument();
    expect(earned.getByText("25 Free and 25 Back at Winter Classic")).toBeInTheDocument();
    expect(earned.getByText("Qualified for ISL Champs")).toBeInTheDocument();
    expect(earned.queryByText("First evaluation")).toBeNull();
    fireEvent.click(earned.getByRole("button", { name: "Show all 6" }));
    expect(earned.getByText("First evaluation")).toBeInTheDocument();
    expect(earned.getByText("Oct 20, 2025")).toBeInTheDocument();
  });

  it("explains an empty tab", () => {
    renderTab({ closest: null, upNext: [], earned: [] });
    expect(screen.getByText(/Nothing in progress yet/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Up next" })).toBeNull();
    expect(screen.getByText(/Nothing yet\. Lessons/)).toBeInTheDocument();
  });
});
