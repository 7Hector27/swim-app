import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SlippedStatus } from "@swim-app/shared";

import { __TEST__ } from "@/components/CategoryRadar/CategoryRadar";
import OverviewTab from "@/content/CoachSwimmerDetailContent/tabs/OverviewTab";
import { makeCoachSwimmerDetail } from "./fixtures/coachSwimmerDetail";
import { makeGroup, makeInsights, makeSession, makeSkill } from "./fixtures/skillInsights";

const swimmer = makeCoachSwimmerDetail();

const SLIP: SlippedStatus = {
  kind: "slipped",
  fromGrade: 3,
  toGrade: 2,
  nowGrade: 2,
  lowestGrade: 2,
  context: "practice",
  fromDate: "2026-12-15",
  toDate: "2026-12-16",
  nowDate: "2026-12-16",
};

function section(name: string) {
  return within(screen.getByRole("region", { name }));
}

function dots(card: HTMLElement) {
  return [...card.querySelectorAll("[data-dot]")].map((dot) => dot.getAttribute("data-dot"));
}

// The level a point on the radar stands for, from its distance to the center.
function radarValue(point: Element) {
  const { CX, CY, SHAPE_RADIUS } = __TEST__;
  const x = Number(point.getAttribute("cx")) - CX;
  const y = Number(point.getAttribute("cy")) - CY;
  return (Math.hypot(x, y) / SHAPE_RADIUS) * 5;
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

function evaluatedAs(groupName: string) {
  return {
    evaluations: makeInsights().evaluations.map((evaluation) => ({ ...evaluation, groupName })),
  };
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

  it("shows a group's change only when skills were rated in both evaluations", () => {
    const groups = [
      makeGroup("freestyle", "Freestyle", { average: 1.4, firstAverage: 2, ratedInBoth: { firstAverage: 1.5, latestAverage: 1.5 }, evaluationCount: 5 }),
      makeGroup("racing", "Racing", { average: 1.2, firstAverage: 2, evaluationCount: 2 }),
      makeGroup("butterfly", "Butterfly", { average: 2.2, firstAverage: 2, ratedInBoth: { firstAverage: 3, latestAverage: 2.5 }, evaluationCount: 2 }),
    ];
    render(<OverviewTab swimmer={swimmer} insights={makeInsights({ groups })} />);
    const row = (name: string) => section("Snapshot").getByText(name, { selector: "li > span" }).closest("li");
    expect(row("Freestyle")).toHaveTextContent(/^Freestyle1\.4Same$/);
    expect(row("Racing")).toHaveTextContent(/^Racing1\.2$/);
    expect(row("Butterfly")).toHaveTextContent(/^Butterfly2\.2Down 0\.5$/);
  });

  // Lily's groups: current average, then the averages of the skills rated in both
  // the first and latest evaluations, and the label they give.
  it("puts the radar's dashed points as far away as the label says", () => {
    const lily = [
      { name: "Fundamentals", average: 3, both: [1.5, 3], label: "Up 1.5", gap: 1.5 },
      { name: "Water confidence", average: 1.2, both: null, label: "1 evaluation", gap: null },
      { name: "Freestyle", average: 1.37, both: [2, 2], label: "Same", gap: 0 },
      { name: "Backstroke", average: 1.88, both: [1.67, 2], label: "Up 0.3", gap: 0.3 },
      { name: "Breaststroke", average: 1.79, both: [2, 2], label: "Same", gap: 0 },
      { name: "Butterfly", average: 1.76, both: [2, 2], label: "Same", gap: 0 },
      { name: "Starts and turns", average: 1.73, both: [1.67, 2], label: "Up 0.3", gap: 0.3 },
      { name: "IM turns", average: 1.2, both: null, label: "1 evaluation", gap: null },
      { name: "Racing", average: 1.6, both: null, label: "1 evaluation", gap: null },
    ];
    const groups = lily.map(({ name, average, both }) =>
      makeGroup(name, name, {
        average,
        ratedCount: 5,
        firstAverage: 2,
        ratedInBoth: both && { firstAverage: both[0]!, latestAverage: both[1]! },
        evaluationCount: both ? 2 : 1,
      }),
    );
    render(<OverviewTab swimmer={swimmer} insights={makeInsights({ groups })} />);
    const snapshot = section("Snapshot");

    for (const { name, average, label, gap } of lily) {
      const row = snapshot.getByText(name, { selector: "li > span" }).closest("li");
      expect(row).toHaveTextContent(label);
      const dashedPoint = document.querySelector(`[data-first-evaluation="${name}"]`);
      if (gap === null) expect(dashedPoint, name).toBeNull();
      else expect(average - radarValue(dashedPoint!), name).toBeCloseTo(gap);
    }
  });

  it("offers to add a focus when none was set", () => {
    const evaluations = makeInsights().evaluations.map((evaluation) => ({
      ...evaluation,
      coachingPriority: null,
    }));
    render(<OverviewTab swimmer={swimmer} insights={makeInsights({ evaluations })} />);
    const last = section("Last worked on");
    expect(
      last.getByText("No focus was set for next time in this evaluation."),
    ).toBeInTheDocument();
    expect(last.queryByText("Focus for next time")).toBeNull();
    expect(last.getByRole("link", { name: "Add a focus" })).toHaveAttribute(
      "href",
      last.getByRole("link", { name: "Open evaluation" }).getAttribute("href"),
    );
    // The coach's note isn't lost with it.
    expect(last.getByText("Eyes down on the push off.")).toBeInTheDocument();
  });

  it("uses the swimmer's name instead of pronouns", () => {
    render(<OverviewTab swimmer={swimmer} insights={makeInsights()} />);
    expect(
      screen.getByText(/^Bar is the current average\. Up or down compares skills rated in both/),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\b(he|she|they|his|her|their)\b/i);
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
    expect(card).toHaveTextContent("Was Competent, now Developing");
    expect(card).not.toHaveTextContent("Dipped");
    expect(card).toHaveTextContent(
      "PracticeCompetent Dec 15, Developing Dec 16Clears at Competent",
    );
    expect(card).toHaveTextContent("EmergingMastery");
    expect(dots(card)).toEqual(["reached", "current", "previous", "ahead", "ahead"]);
    expect(attention.queryByRole("link")).toBeNull();
  });

  it("tracks a partly recovered slip at the level the skill is at now", () => {
    renderSlips([
      { ...SLIP, fromGrade: 5, toGrade: 1, nowGrade: 3, lowestGrade: 1, nowDate: "2026-12-20" },
    ]);
    const card = section("Needs attention").getByRole("listitem");
    expect(card).toHaveTextContent("Was Mastery, now Competent");
    expect(card).toHaveTextContent("Dipped to Emerging in between, partly back.");
    expect(card).toHaveTextContent("Mastery Dec 15, Competent Dec 20");
    expect(card).toHaveTextContent("Clears at Mastery");
    expect(dots(card)).toEqual(["reached", "reached", "current", "ahead", "previous"]);
  });

  it("gives each track its own arrowhead", () => {
    renderSlips([SLIP, SLIP]);
    const arrows = [...document.querySelectorAll("[data-slip-arrow]")];
    const markerIds = arrows.map((arrow) => arrow.closest("svg")!.querySelector("marker")!.id);
    expect(new Set(markerIds).size).toBe(2);
    expect(arrows.map((arrow) => arrow.getAttribute("marker-start"))).toEqual(
      markerIds.map((markerId) => `url(#${markerId})`),
    );
  });

  it("has no current dot for a grade below the scale", () => {
    renderSlips([{ ...SLIP, fromGrade: 2, toGrade: "not_legal", nowGrade: "not_legal", lowestGrade: "not_legal" }]);
    const card = section("Needs attention").getByRole("listitem");
    expect(card).toHaveTextContent("Was Developing, now Not legal");
    expect(dots(card)).toEqual(["ahead", "previous", "ahead", "ahead", "ahead"]);
  });

  it("puts a part of a start under Starts and turns, even from a stroke evaluation", () => {
    const skills = [
      makeSkill("track-start", "Track start", [], {
        isComposite: true,
        groupSlugs: ["butterfly", "starts"],
      }),
      makeSkill("reaction", "Reaction", [makeSession(16, 2, { change: "slipped" })], {
        groupSlugs: [],
        parentSlug: "track-start",
        parentName: "Track start",
        status: SLIP,
      }),
    ];
    render(
      <OverviewTab swimmer={swimmer} insights={makeInsights({ skills, ...evaluatedAs("Butterfly") })} />,
    );
    expect(section("Needs attention").getByRole("listitem")).toHaveTextContent(
      /^Starts and turnsTrack start: Reaction/,
    );
  });

  it("drops the stroke from the name only when the group already says it", () => {
    const skills = [
      makeSkill("fly-tempo", "Tempo (Butterfly)", [makeSession(16, 2, { change: "slipped" })], {
        status: SLIP,
      }),
    ];
    const { unmount } = render(
      <OverviewTab swimmer={swimmer} insights={makeInsights({ skills, ...evaluatedAs("Butterfly") })} />,
    );
    expect(section("Needs attention").getByRole("listitem")).toHaveTextContent(/^ButterflyTempoWas/);
    unmount();
    render(
      <OverviewTab swimmer={swimmer} insights={makeInsights({ skills, ...evaluatedAs("Racing") })} />,
    );
    expect(section("Needs attention").getByRole("listitem")).toHaveTextContent(
      /^RacingTempo \(Butterfly\)Was/,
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
    expect(snapshot.getByText("2.7 avg · up 0.3 since first evaluation")).toBeInTheDocument();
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
    expect(season.getByText("skill moved up").nextSibling).toHaveTextContent(/^1$/);
    expect(season.getByText("rated for the first time").nextSibling).toHaveTextContent(/^2$/);
    expect(season.getByText("2 evaluations since December, last one Dec 16")).toBeInTheDocument();
    expect(
      season.getByText(`Where ${swimmer.firstName}’s 3 rated skills are now`),
    ).toBeInTheDocument();
    expect(season.getByText("Developing 2")).toBeInTheDocument();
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

