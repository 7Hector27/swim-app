import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SlippedStatus } from "@swim-app/shared";

import OverviewTab from "@/content/CoachSwimmerDetailContent/tabs/OverviewTab";
import { makeCoachSwimmerDetail } from "./fixtures/coachSwimmerDetail";
import { makeInsights, makeSession, makeSkill } from "./fixtures/skillInsights";

const swimmer = makeCoachSwimmerDetail();

const SLIP: SlippedStatus = {
  kind: "slipped",
  fromGrade: 3,
  toGrade: 2,
  nowGrade: 2,
  context: "practice",
  fromDate: "2026-12-15",
  toDate: "2026-12-16",
};

function section(name: string) {
  return within(screen.getByRole("region", { name }));
}

function dots(card: HTMLElement) {
  return [...card.querySelectorAll("[data-dot]")].map((dot) => dot.getAttribute("data-dot"));
}

// One skill per slip, all at Developing except the weakest.
function renderSlips(slips: SlippedStatus[], weakestIndex?: number) {
  const skills = slips.map((status, index) =>
    makeSkill(`skill-${index}`, `Skill ${index}`, [makeSession(16, index === weakestIndex ? 1 : 2)], {
      status,
    }),
  );
  render(<OverviewTab swimmer={swimmer} insights={makeInsights({ skills })} />);
}

describe("OverviewTab", () => {
  it("shows the latest evaluation with its focus, note and what moved up", () => {
    render(<OverviewTab swimmer={swimmer} insights={makeInsights()} />);
    const last = section("Last worked on");
    expect(last.getByText("16")).toBeInTheDocument();
    expect(last.getByText(/^Wednesday, December/)).toHaveTextContent(
      "Wednesday, DecemberFundamentals evaluation, Practice",
    );
    expect(last.getByText("Focus for next time")).toBeInTheDocument();
    expect(last.getByText("Static streamline")).toBeInTheDocument();
    expect(last.getByText(/Eyes down on the push off/)).toBeInTheDocument();
    const tile = last.getByRole("listitem");
    expect(tile).toHaveTextContent("Core stabilityDeveloping to Advanced");
    const steps = [...tile.querySelectorAll("[data-step]")].map((step) =>
      step.getAttribute("data-step"),
    );
    expect(steps).toEqual(["before", "before", "gained", "gained", "empty"]);
    expect(last.queryByText(/slipped|same|corrected/i)).toBeNull();
    expect(last.getByRole("link", { name: "Open evaluation" })).toHaveAttribute(
      "href",
      expect.stringContaining("editSession="),
    );
  });

  it("prefers the note on the skill in focus", () => {
    const base = makeInsights();
    const skills = base.skills.map((skill) =>
      skill.slug === "static-streamline"
        ? {
            ...skill,
            sessions: skill.sessions.map((entry) => ({ ...entry, notes: ["Squeeze the ears."] })),
          }
        : skill,
    );
    render(<OverviewTab swimmer={swimmer} insights={makeInsights({ skills })} />);
    const last = section("Last worked on");
    expect(last.getByText("Squeeze the ears.")).toBeInTheDocument();
    expect(last.queryByText(/Eyes down on the push off/)).toBeNull();
  });

  it("shows four skills that moved up and links to the rest", () => {
    const skills = Array.from({ length: 6 }, (_, index) =>
      makeSkill(`skill-${index}`, `Skill ${index}`, [
        makeSession(16, 2, { change: "up", previousGrade: 1 }),
      ]),
    );
    render(<OverviewTab swimmer={swimmer} insights={makeInsights({ skills })} />);
    const last = section("Last worked on");
    expect(last.getAllByRole("listitem")).toHaveLength(4);
    expect(last.getByRole("link", { name: /^\+2 more/ })).toHaveAttribute(
      "href",
      expect.stringContaining("editSession="),
    );
  });

  it("says so when nothing moved up", () => {
    const skills = makeInsights().skills.filter((skill) => skill.slug !== "core-stability");
    render(<OverviewTab swimmer={swimmer} insights={makeInsights({ skills })} />);
    const last = section("Last worked on");
    expect(last.getByText("No skills moved up that day.")).toBeInTheDocument();
    expect(last.queryByRole("listitem")).toBeNull();
    expect(last.getByRole("link", { name: "Open evaluation" })).toBeInTheDocument();
  });

  it("says what the next level takes", () => {
    render(<OverviewTab swimmer={swimmer} insights={makeInsights()} />);
    const next = section("Working on next");
    expect(next.getAllByText("Developing · 2 of 5")).toHaveLength(2);
    expect(next.getByText("To reach Competent:")).toBeInTheDocument();
  });

  it("shows a card for each slip, and no other status", () => {
    render(<OverviewTab swimmer={swimmer} insights={makeInsights()} />);
    const attention = section("Needs attention");
    expect(attention.getByText("1 slip in the last 30 days")).toBeInTheDocument();
    expect(
      attention.getByText("A slip is a lower rating than last time in the same context."),
    ).toBeInTheDocument();
    const card = attention.getByRole("listitem");
    expect(card).toHaveTextContent(/^FundamentalsBreath control/);
    expect(card).toHaveTextContent("Stepped back from Competent to Developing");
    expect(card).not.toHaveTextContent(", now");
    expect(card).toHaveTextContent("PracticeDec 15 to Dec 16Clears at Competent");
    expect(card).toHaveTextContent("EmergingMastery");
    expect(dots(card)).toEqual(["reached", "current", "previous", "ahead", "ahead"]);
    expect(attention.queryByRole("link")).toBeNull();
  });

  it("tracks a partly recovered slip at the level the skill is at now", () => {
    renderSlips([{ ...SLIP, fromGrade: 5, toGrade: 2, nowGrade: 3 }]);
    const card = section("Needs attention").getByRole("listitem");
    expect(card).toHaveTextContent("Stepped back from Mastery to Developing, now Competent");
    expect(card).toHaveTextContent("Clears at Mastery");
    expect(dots(card)).toEqual(["reached", "reached", "current", "ahead", "previous"]);
  });

  it("has no current dot for a grade below the scale", () => {
    renderSlips([{ ...SLIP, fromGrade: 2, toGrade: "not_legal", nowGrade: "not_legal" }]);
    const card = section("Needs attention").getByRole("listitem");
    expect(card).toHaveTextContent("Stepped back from Developing to Not legal");
    expect(dots(card)).toEqual(["ahead", "previous", "ahead", "ahead", "ahead"]);
  });

  it("names the group that was being evaluated, not every group the skill is in", () => {
    const base = makeInsights();
    const skills = [
      makeSkill("reaction", "Reaction", [makeSession(16, 2, { change: "slipped" })], {
        groupSlugs: [],
        parentSlug: "track-start",
        parentName: "Track start",
        status: SLIP,
      }),
    ];
    const evaluations = base.evaluations.map((evaluation) => ({
      ...evaluation,
      groupSlug: "starts",
      groupName: "Starts and turns",
    }));
    render(<OverviewTab swimmer={swimmer} insights={makeInsights({ skills, evaluations })} />);
    expect(section("Needs attention").getByRole("listitem")).toHaveTextContent(
      /^Starts and turnsTrack start: Reaction/,
    );
  });

  it("says so when nothing is slipped", () => {
    renderSlips([]);
    const attention = section("Needs attention");
    expect(attention.getByText("No slips in the last 30 days.")).toBeInTheDocument();
    expect(attention.queryByText(/lower rating/)).toBeNull();
  });

  it("shows three slips, weakest first, and links to the rest", () => {
    renderSlips([SLIP, SLIP, SLIP, SLIP], 3);
    const attention = section("Needs attention");
    expect(attention.getAllByRole("listitem")).toHaveLength(3);
    expect(attention.getAllByRole("listitem")[0]).toHaveTextContent("Skill 3");
    expect(attention.getByRole("link", { name: "See all 4" })).toHaveAttribute(
      "href",
      `/coach/swimmers/${swimmer.id}?tab=skills&show=slipped`,
    );
  });

  it("covers rated and unrated groups in the snapshot", () => {
    render(<OverviewTab swimmer={swimmer} insights={makeInsights()} />);
    const snapshot = section("Snapshot");
    expect(snapshot.getByText("1 of 2 groups")).toBeInTheDocument();
    expect(snapshot.getByText("2.7 avg · up 0.4 since first evaluation")).toBeInTheDocument();
    expect(snapshot.getByText("Not rated yet · 1 group")).toBeInTheDocument();
    expect(snapshot.getAllByTestId("category-radar-unrated")).toHaveLength(1);
    // The averages are in the list beside the radar, not on it.
    for (const label of snapshot.getAllByTestId("category-radar-label")) {
      expect(label.textContent).not.toMatch(/\d/);
    }
  });

  it("ends with the season and its recent wins", () => {
    render(<OverviewTab swimmer={swimmer} insights={makeInsights()} />);
    const season = section("This season");
    expect(season.getByText("2 evaluations · last graded Dec 16")).toBeInTheDocument();
    expect(season.getByText("Now Advanced · Dec 16")).toBeInTheDocument();
  });

  it("invites a first evaluation when there are none", () => {
    render(
      <OverviewTab swimmer={swimmer} insights={makeInsights({ evaluations: [], skills: [] })} />,
    );
    expect(screen.getByRole("heading", { name: "No evaluations yet" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Snapshot" })).toBeNull();
  });
});

