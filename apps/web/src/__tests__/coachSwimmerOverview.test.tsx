import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SlippedStatus } from "@swim-app/shared";

import { slippedSkills, slipSummary } from "@/content/CoachSwimmerDetailContent/skillWording";
import OverviewTab from "@/content/CoachSwimmerDetailContent/tabs/OverviewTab";
import { makeCoachSwimmerDetail } from "./fixtures/coachSwimmerDetail";
import { LEVELS, makeInsights, makeSession, makeSkill } from "./fixtures/skillInsights";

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

  it("lists slipped skills only, with one legend entry", () => {
    render(<OverviewTab swimmer={swimmer} insights={makeInsights()} />);
    const attention = section("Needs attention");
    const rows = attention.getAllByRole("listitem");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Breath control");
    expect(rows[0]).toHaveTextContent("Competent to Developing");
    expect(rows[0]).toHaveTextContent("Practice on Dec 15, practice on Dec 16");
    expect(attention.queryByText(/holding|waiting/i)).toBeNull();
    expect(attention.queryByTitle(/built on/i)).toBeNull();
    expect(attention.queryByRole("button")).toBeNull();
  });

  it("says so when nothing is slipped", () => {
    const skills = makeInsights().skills.filter((skill) => skill.status?.kind !== "slipped");
    render(<OverviewTab swimmer={swimmer} insights={makeInsights({ skills })} />);
    expect(
      section("Needs attention").getByText("No open slips from the last 30 days."),
    ).toBeInTheDocument();
  });

  it("shows five slipped skills, weakest first, until asked for all", () => {
    const skills = Array.from({ length: 7 }, (_, index) =>
      makeSkill(`skill-${index}`, `Skill ${index}`, [makeSession(16, index === 6 ? 1 : 2)], {
        status: SLIP,
      }),
    );
    render(<OverviewTab swimmer={swimmer} insights={makeInsights({ skills })} />);
    const attention = section("Needs attention");
    expect(attention.getAllByRole("listitem")).toHaveLength(5);
    expect(attention.getAllByRole("listitem")[0]).toHaveTextContent("Skill 6");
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

describe("slippedSkills", () => {
  it("says where a skill is now once it is part of the way back", () => {
    const skill = makeSkill("sculling", "Sculling", [makeSession(16, 3)], {
      status: { ...SLIP, fromGrade: 4, toGrade: 2, nowGrade: 3 },
    });
    const [entry] = slippedSkills([skill]);
    expect(slipSummary(entry!.slip, LEVELS)).toBe("Advanced to Developing · now Competent");
  });
});
