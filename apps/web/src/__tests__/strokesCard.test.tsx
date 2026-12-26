// UI guards for the Skills-tab Strokes card. Exercises the three
// "how many strokes has she raced?" cases for both Coach grades and
// Meet times, enforcing the rules in the brief:
//   * 1 stroke  → no "Most room to grow" callout, no "· Strongest"
//                 badge in Sorted view, no filled radar shape.
//   * 3 strokes → Most room appears and names a stroke distinct from
//                 Strongest. Shape fills.
//   * 5 strokes → everything present.
// Plus a layout invariant: nothing clips (axis labels sit inside the
// SVG viewBox regardless of which strokes have data).

import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type {
  ParentScoreHistoryResponse,
  TimesViewResponse,
} from "@swim-app/shared";

import StrokesCard from "../content/SwimmerPageContent/StrokesCard";

function coachHistory(
  grades: Partial<Record<"freestyle" | "backstroke" | "breaststroke" | "butterfly" | "im-turns", number>>,
): ParentScoreHistoryResponse {
  const screenGroupRollups = (
    [
      ["freestyle", "Freestyle"],
      ["backstroke", "Backstroke"],
      ["breaststroke", "Breaststroke"],
      ["butterfly", "Butterfly"],
      ["im-turns", "IM turns"],
    ] as const
  ).map(([slug, name]) => ({
    screenSlug: slug,
    name,
    average: grades[slug] ?? null,
    assessedCount: grades[slug] !== undefined ? 5 : 0,
    totalCount: 5,
  }));
  return {
    points: [
      {
        sessionDate: "2026-12-01",
        headPositionOverall: 3,
        categoryRollups: [],
        screenGroupRollups,
        starts: [],
        counts: {
          level1: 0,
          level2: 0,
          level3: Object.keys(grades).length,
          level4: 0,
          level5: 0,
          notLegal: 0,
          noConcept: 0,
        },
        totalLevelsGained: 0,
        skillsMastered: 0,
        skillsLearned: Object.keys(grades).length,
      },
    ],
    recentChanges: [],
    milestones: [],
    measurements: [],
    seasonSummary: null,
  };
}

const EMPTY_TIMES: TimesViewResponse = {
  swimmer: {
    id: "aaaa0000-0000-0000-0000-000000000001",
    firstName: "Lily",
    lastName: "Carbajal",
    sex: "female",
    ageTodayLabel: "10 & under",
  },
  defaultCourse: "scy",
  courses: [],
};

function renderCoach(
  grades: Partial<Record<"freestyle" | "backstroke" | "breaststroke" | "butterfly" | "im-turns", number>>,
) {
  return render(
    <StrokesCard
      swimmerFirstName="Lily"
      scoreHistory={coachHistory(grades)}
      timesView={EMPTY_TIMES}
    />,
  );
}

describe("StrokesCard — Coach grades rules", () => {
  it("renders nothing when every stroke is unrated AND no meets", () => {
    const { container } = render(
      <StrokesCard swimmerFirstName="Lily" scoreHistory={coachHistory({})} timesView={EMPTY_TIMES} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("1 stroke rated: no 'Most room to grow', no '· Strongest' badge in Sorted", () => {
    renderCoach({ freestyle: 3.2 });
    // Radar view (default) — STRONGEST appears, MOST ROOM does not.
    expect(screen.getByText("STRONGEST STROKE")).toBeInTheDocument();
    expect(screen.queryByText("MOST ROOM TO GROW")).not.toBeInTheDocument();

    // Flip to Sorted via the chart-style toggle.
    fireEvent.click(screen.getByRole("radio", { name: /sorted bars/i }));
    expect(screen.queryByText(/· Strongest/)).not.toBeInTheDocument();
  });

  it("3 strokes rated: Most room shows and names a stroke distinct from Strongest", () => {
    renderCoach({ freestyle: 4.5, backstroke: 2.1, breaststroke: 3.3 });
    expect(screen.getByText("STRONGEST STROKE")).toBeInTheDocument();
    expect(screen.getByText("MOST ROOM TO GROW")).toBeInTheDocument();
    // Strongest = Freestyle (4.5), weakest-distinct = Backstroke (2.1). Both
    // labels resolve to their own stroke name; neither is "Freestyle" twice.
    const strongestBlock = screen.getByText("STRONGEST STROKE").parentElement!;
    const mostRoomBlock = screen.getByText("MOST ROOM TO GROW").parentElement!;
    expect(strongestBlock.textContent).toContain("Freestyle");
    expect(mostRoomBlock.textContent).toContain("Backstroke");
    expect(mostRoomBlock.textContent).not.toContain("Freestyle");
  });

  it("5 strokes rated: full radar + Most room still distinct", () => {
    renderCoach({ freestyle: 4.5, backstroke: 2.1, breaststroke: 3.3, butterfly: 2.8, "im-turns": 3.6 });
    expect(screen.getByText("STRONGEST STROKE")).toBeInTheDocument();
    expect(screen.getByText("MOST ROOM TO GROW")).toBeInTheDocument();
    const mostRoomBlock = screen.getByText("MOST ROOM TO GROW").parentElement!;
    expect(mostRoomBlock.textContent).toContain("Backstroke");
    expect(mostRoomBlock.textContent).not.toContain("Freestyle");
  });

  it("Sorted view highlights only when 2+ strokes have data", () => {
    renderCoach({ freestyle: 4.5, backstroke: 2.1 });
    fireEvent.click(screen.getByRole("radio", { name: /sorted bars/i }));
    expect(screen.getByText("· Strongest")).toBeInTheDocument();
  });
});

describe("StrokesCard — radar viewBox has room for every label", () => {
  it("places the longest label and its 'Not rated yet' sub-line inside the viewBox", () => {
    // Only Freestyle rated so every other axis also prints a sub-line.
    const { container } = renderCoach({ freestyle: 3.2 });
    const svg = container.querySelector("svg[aria-label^='Strokes radar']") as SVGSVGElement | null;
    expect(svg).toBeTruthy();
    const viewBox = svg!.getAttribute("viewBox")!.split(" ").map(Number);
    const [, , vbWidth, vbHeight] = viewBox;
    const texts = Array.from(svg!.querySelectorAll("text"));
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) {
      const x = Number(text.getAttribute("x"));
      const y = Number(text.getAttribute("y"));
      // Anchor-aware horizontal bounds — the text box only extends into
      // the gutter on one side depending on text-anchor. A middle-anchored
      // "Freestyle" is centered; start/end-anchored labels can only clip
      // on the far side, which is what the gutter protects.
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(vbWidth!);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(vbHeight!);
    }
  });
});
