import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { explainStatus } from "@/content/CoachSwimmerDetailContent/skillWording";
import OverviewTab from "@/content/CoachSwimmerDetailContent/tabs/OverviewTab";
import { makeCoachSwimmerDetail } from "./fixtures/coachSwimmerDetail";
import { LEVELS, makeInsights, makeSession, makeSkill } from "./fixtures/skillInsights";

const swimmer = makeCoachSwimmerDetail();

function section(name: string) {
  return within(screen.getByRole("region", { name }));
}

describe("OverviewTab", () => {
  it("shows the latest evaluation with its focus, note and what moved up", () => {
    render(<OverviewTab swimmer={swimmer} insights={makeInsights()} />);
    const last = section("Last worked on");
    expect(last.getByText("Dec 16 · Fundamentals evaluation · Practice")).toBeInTheDocument();
    expect(last.getByText("Static streamline")).toBeInTheDocument();
    expect(last.getByText(/Eyes down on the push off/)).toBeInTheDocument();
    expect(last.getByText("Core stability")).toBeInTheDocument();
    expect(last.getByText("now Advanced")).toBeInTheDocument();
    expect(last.getByRole("link", { name: "Open evaluation" })).toHaveAttribute(
      "href",
      expect.stringContaining("editSession="),
    );
  });

  it("says what the next level takes", () => {
    render(<OverviewTab swimmer={swimmer} insights={makeInsights()} />);
    const next = section("Working on next");
    expect(next.getAllByText("Developing · 2 of 5")).toHaveLength(2);
    expect(next.getByText("To reach Competent:")).toBeInTheDocument();
  });

  it("lists slipped before holding, and never offers to make one the focus", () => {
    render(<OverviewTab swimmer={swimmer} insights={makeInsights()} />);
    const attention = section("Needs attention");
    const rows = attention.getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Breath control");
    expect(rows[0]).toHaveTextContent("Competent to Developing");
    expect(rows[1]).toHaveTextContent("Developing in both rated sessions");
    expect(attention.queryByRole("button")).toBeNull();
  });

  it("shows five skills that need attention until asked for all", () => {
    const skills = Array.from({ length: 7 }, (_, index) =>
      makeSkill(`skill-${index}`, `Skill ${index}`, [makeSession(15, 1), makeSession(16, 1)], {
        status: { kind: "holding", sessionsInRow: 2 },
      }),
    );
    render(<OverviewTab swimmer={swimmer} insights={makeInsights({ skills })} />);
    const attention = section("Needs attention");
    expect(attention.getAllByRole("listitem")).toHaveLength(5);
    fireEvent.click(attention.getByRole("button", { name: "Show all 7" }));
    expect(attention.getAllByRole("listitem")).toHaveLength(7);
  });

  it("covers rated and unrated groups in the snapshot", () => {
    render(<OverviewTab swimmer={swimmer} insights={makeInsights()} />);
    const snapshot = section("Snapshot");
    expect(snapshot.getByText("1 of 2 groups")).toBeInTheDocument();
    expect(snapshot.getByText("2.7 avg · up 0.4 since first evaluation")).toBeInTheDocument();
    expect(snapshot.getByText("Not rated yet · 1 group")).toBeInTheDocument();
    expect(snapshot.getAllByTestId("category-radar-unrated")).toHaveLength(1);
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

describe("explainStatus", () => {
  it("names the weaker skill a waiting skill follows", () => {
    const skill = makeSkill("water-treading", "Treading water", [makeSession(16, 2)], {
      status: { kind: "waiting", foundationSlug: "water-front-float", foundationGrade: 2 },
      waitingOnName: "Front float",
    });
    expect(explainStatus(skill, LEVELS)).toEqual({
      summary: "Developing · built on Front float",
      detail: "Front float is still Developing, so this follows it",
    });
  });

  it("counts a longer run and says when it began", () => {
    const skill = makeSkill(
      "sculling",
      "Sculling",
      [makeSession(1, 3), makeSession(3, 1), makeSession(9, 2), makeSession(16, 2)],
      { status: { kind: "holding", sessionsInRow: 3 } },
    );
    expect(explainStatus(skill, LEVELS)).toEqual({
      summary: "Developing or lower in the last 3 rated sessions",
      detail: "Since Dec 3 · not waiting on another skill",
    });
  });
});
