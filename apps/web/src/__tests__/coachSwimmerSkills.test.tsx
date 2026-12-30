import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  countByFilter,
  parseSkillFilter,
  skillsByPace,
} from "@/content/CoachSwimmerDetailContent/skills/skillViews";
import SkillsTab from "@/content/CoachSwimmerDetailContent/tabs/SkillsTab";
import { makeCoachSwimmerDetail } from "./fixtures/coachSwimmerDetail";
import { makeGroup, makeInsights, makeSession, makeSkill } from "./fixtures/skillInsights";

const swimmer = makeCoachSwimmerDetail();

function renderTab(insights = makeInsights()) {
  render(<SkillsTab swimmer={swimmer} insights={insights} />);
}

function allSkills() {
  return within(screen.getByRole("region", { name: "All skills" }));
}

describe("SkillsTab", () => {
  it("opens on the filter it's given, and ignores an unknown one", () => {
    render(<SkillsTab swimmer={swimmer} insights={makeInsights()} initialFilter="slipped" />);
    const table = within(allSkills().getByRole("table"));
    expect(table.getByText("Breath control")).toBeInTheDocument();
    expect(table.queryByText("Core stability")).toBeNull();
    expect(parseSkillFilter("slipped")).toBe("slipped");
    expect(parseSkillFilter("nonsense")).toBe("all");
    expect(parseSkillFilter(undefined)).toBe("all");
  });

  it("summarises where the swimmer stands and never says screens", () => {
    renderTab();
    const standing = within(
      screen.getByRole("region", { name: `Where ${swimmer.firstName} stands` }),
    );
    expect(standing.getByText("3 / 8")).toBeInTheDocument();
    expect(standing.getByText("5 not rated yet")).toBeInTheDocument();
    expect(standing.getByText("Fundamentals evaluation")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/screen/i);
  });

  it("opens on the heatmap and marks the slip", () => {
    renderTab();
    const table = within(allSkills().getByRole("table"));
    expect(table.getAllByRole("columnheader")).toHaveLength(4);
    expect(table.getByText("Developing, practice on Dec 16, level dropped")).toBeInTheDocument();
    expect(table.getByText("+2")).toBeInTheDocument();
  });

  it("explains every status mark in the heatmap legend", () => {
    renderTab();
    for (const label of ["Level dropped", "Slipped", "Holding", "Waiting"]) {
      expect(allSkills().getAllByText(label).length).toBeGreaterThan(0);
    }
  });

  it("opens a skill with its coach-only details", () => {
    renderTab();
    const toggle = allSkills().getByRole("button", { name: /Breath control/ });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("img", { name: /Breath control over time/ })).toBeInTheDocument();
    expect(screen.getByText("Fault tags · Coach only")).toBeInTheDocument();
    expect(screen.getByText("Holds breath")).toBeInTheDocument();
    expect(screen.getByText(/3 to 2, practice to practice/)).toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.queryByText("Holds breath")).toBeNull();
  });

  it("filters by status and by what isn't rated", () => {
    const unrated = makeSkill("free-kick", "Kick", [], { groupSlugs: ["freestyle"] });
    const base = makeInsights();
    renderTab(
      makeInsights({
        skills: [...base.skills, unrated],
        groups: [
          base.groups[0]!,
          makeGroup("freestyle", "Freestyle", { skillSlugs: ["free-kick"], totalCount: 1 }),
        ],
      }),
    );
    const filter = screen.getByRole("combobox", { name: "Show:" });
    expect(within(filter).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "All 3",
      "Slipped 1",
      "Holding 1",
      "Waiting 0",
      "Moved up 1",
      "Not rated 1",
    ]);
    fireEvent.change(filter, { target: { value: "slipped" } });
    expect(allSkills().getByRole("button", { name: /Breath control/ })).toBeInTheDocument();
    expect(allSkills().queryByRole("button", { name: /Core stability/ })).toBeNull();

    fireEvent.change(filter, { target: { value: "notRated" } });
    expect(allSkills().getByRole("button", { name: /Freestyle/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(allSkills().getByText("Kick")).toBeInTheDocument();

    fireEvent.change(filter, { target: { value: "waiting" } });
    expect(allSkills().getByText("No skills match this filter.")).toBeInTheDocument();
  });

  it("counts a skill at no concept as not rated, like the total above", () => {
    const noConcept = makeSkill("free-kick", "Kick", [makeSession(16, "no_concept")], {
      groupSlugs: ["fundamentals"],
    });
    const skills = [...makeInsights().skills, noConcept];
    expect(countByFilter(skills)).toMatchObject({ all: 3, notRated: 1 });
  });

  it("lists a slipped part of a start under its start's group, and marks it in Starts", () => {
    const base = makeInsights();
    const slip = base.skills[0]!;
    const start = makeSkill("track-start", "Track start", [makeSession(16, 2)], {
      isComposite: true,
      groupSlugs: ["starts"],
    });
    const reaction = makeSkill("reaction", "Reaction", slip.sessions, {
      groupSlugs: [],
      parentSlug: "track-start",
      parentName: "Track start",
      status: slip.status,
    });
    renderTab(
      makeInsights({
        skills: [...base.skills, start, reaction],
        groups: [
          base.groups[0]!,
          makeGroup("starts", "Starts and turns", { skillSlugs: ["track-start"], totalCount: 1 }),
        ],
        starts: [
          {
            slug: "track-start",
            name: "Track start",
            grade: { status: "graded", grade: 2 },
            average: 2,
            componentSlugs: ["reaction"],
            lastRatedOn: "2026-12-16",
          },
        ],
      }),
    );
    const filter = screen.getByRole("combobox", { name: "Show:" });
    // "All" counts the start once, not its part.
    expect(within(filter).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "All 4",
      "Slipped 2",
      "Holding 1",
      "Waiting 0",
      "Moved up 1",
      "Not rated 0",
    ]);
    expect(allSkills().queryByText("Track start: Reaction")).toBeNull();

    fireEvent.change(filter, { target: { value: "slipped" } });
    fireEvent.click(allSkills().getByRole("button", { name: /^Starts and turns ?1$/ }));
    const rows = within(allSkills().getByRole("table")).getAllByRole("rowheader");
    expect(rows.map((row) => row.textContent)).toEqual(["Track start: ReactionSlipped"]);

    const starts = within(screen.getByRole("region", { name: "Starts" }));
    expect(starts.getByRole("rowheader", { name: /^Reaction ?Slipped$/ })).toBeInTheDocument();
  });

  it("keeps the last six evaluations until older ones are asked for", () => {
    const days = [1, 2, 3, 4, 5, 6, 7, 8];
    const base = makeInsights();
    renderTab(
      makeInsights({
        evaluations: days.map((day) => ({
          ...base.evaluations[0]!,
          sessionId: makeSession(day, 1).sessionId,
          sessionDate: makeSession(day, 1).sessionDate,
        })),
        skills: [makeSkill("breath-control", "Breath control", days.map((day) => makeSession(day, 2)))],
      }),
    );
    const columnCount = () => allSkills().getAllByRole("columnheader").length - 2;
    expect(columnCount()).toBe(6);
    fireEvent.click(screen.getByRole("button", { name: "Show older evaluations" }));
    expect(columnCount()).toBe(8);
  });

  it("switches between the four views", () => {
    renderTab();
    fireEvent.click(screen.getByRole("radio", { name: "Trends" }));
    expect(screen.getByText("Advanced · +2 since first")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "First vs now" }));
    expect(screen.getByText("Hollow dot: first rating")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Pace" }));
    expect(screen.getByText(/\+2 in 2 evals/)).toBeInTheDocument();
  });

  it("explains each start and shows its measured parts", () => {
    const part = (slug: string, name: string, sessions: ReturnType<typeof makeSession>[]) =>
      makeSkill(slug, name, sessions, {
        groupSlugs: [],
        parentSlug: "track-start",
        parentName: "Track start",
        measurementDirection: slug === "reaction" ? "lower_better" : null,
      });
    const measured = (day: number, value: number) =>
      makeSession(day, 2, { measurement: { value, unit: "seconds" } });
    renderTab(
      makeInsights({
        skills: [
          part("reaction", "Reaction", [measured(15, 0.95), measured(16, 0.82)]),
          part("height", "Height", []),
        ],
        starts: [
          {
            slug: "track-start",
            name: "Track start",
            grade: { status: "in_progress", missing: ["height"] },
            average: null,
            componentSlugs: ["reaction", "height"],
            lastRatedOn: "2026-12-16",
          },
          {
            slug: "relay-start",
            name: "Relay start",
            grade: { status: "in_progress", missing: [] },
            average: null,
            componentSlugs: [],
            lastRatedOn: null,
          },
        ],
      }),
    );
    const starts = within(screen.getByRole("region", { name: "Starts" }));
    expect(starts.getByText("1 of 2 parts rated · Height missing")).toBeInTheDocument();
    expect(starts.getByText("lower is better")).toBeInTheDocument();
    expect(starts.getByText("0.82 s · was 0.95 s")).toBeInTheDocument();
    fireEvent.click(starts.getByRole("button", { name: /Relay start/ }));
    expect(
      starts.getByText("Not started yet. Grade it from the Starts section of an evaluation."),
    ).toBeInTheDocument();
  });
});

describe("skillViews", () => {
  it("counts a skill in every filter it matches", () => {
    expect(countByFilter(makeInsights().skills)).toEqual({
      all: 3,
      slipped: 1,
      holding: 1,
      waiting: 0,
      movedUp: 1,
      notRated: 0,
    });
  });

  it("sorts by pace and leaves out skills rated once", () => {
    const once = makeSkill("once", "Once", [makeSession(16, 2)]);
    const order = skillsByPace([...makeInsights().skills, once]).map((entry) => entry.skill.slug);
    expect(order).toEqual(["core-stability", "static-streamline", "breath-control"]);
  });
});
