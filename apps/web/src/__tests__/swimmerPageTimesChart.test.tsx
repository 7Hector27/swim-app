// Guards that the Times chart plots every swim in the event as its own
// point, including same-day swims and the PB row. Regression: if any
// filter/dedupe step collapsed same-day swims into a single point, the
// "3 swims where 2 are on the same day" case would render only 2 circles.

import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import type {
  ParentGolfScoreTrendsResponse,
  ParentSwimmer,
  TimesViewEventCard,
  TimesViewHistoryRow,
  TimesViewResponse,
} from "@swim-app/shared";

import TimesPanel from "../content/SwimmerPageContent/panels/TimesPanel";

const SWIMMER: ParentSwimmer = {
  id: "aaaa0000-0000-0000-0000-000000000001",
  firstName: "Lily",
  lastName: "Carbajal",
  birthDate: "2015-01-01",
  sex: "female",
  isPublic: false,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
  clubs: [],
  currentLeagues: [],
};

function row(
  swimId: string,
  swumOn: string,
  timeHundredths: number,
  timeString: string,
  isPb: boolean,
): TimesViewHistoryRow {
  return {
    swimId,
    meetId: null,
    meetName: "Meet",
    swumOn,
    timeHundredths,
    timeString,
    isDq: false,
    isPb,
    newCutLabel: null,
  };
}

function event(history: TimesViewHistoryRow[]): TimesViewEventCard {
  const pb = history.reduce<TimesViewHistoryRow | null>((best, candidate) => {
    if (candidate.isDq || candidate.timeHundredths === null) return best;
    if (best === null || candidate.timeHundredths < (best.timeHundredths ?? Infinity)) {
      return candidate;
    }
    return best;
  }, null);
  return {
    eventDistance: 25,
    eventStroke: "free",
    course: "scy",
    bestTimeHundredths: pb?.timeHundredths ?? null,
    bestTimeString: pb?.timeString ?? null,
    bestMeetId: null,
    bestMeetName: pb?.meetName ?? null,
    bestSwumOn: pb?.swumOn ?? null,
    perSet: [],
    history,
  };
}

function viewOf(history: TimesViewHistoryRow[]): TimesViewResponse {
  return {
    swimmer: {
      id: SWIMMER.id,
      firstName: SWIMMER.firstName,
      lastName: SWIMMER.lastName,
      sex: SWIMMER.sex,
      ageTodayLabel: "10 & under",
    },
    defaultCourse: "scy",
    courses: [
      {
        course: "scy",
        swimCount: history.filter((candidate) => !candidate.isDq).length,
        sets: [],
        events: [event(history)],
        focusEvents: [],
      },
    ],
  };
}

const EMPTY_GOLF: ParentGolfScoreTrendsResponse = { trends: [] };

describe("TimesPanel chart renders every swim as its own point", () => {
  it("plots 3 points when 2 of the 3 swims share a date (newest-first history)", () => {
    // API returns newest-first. Two swims on Sep 14, one on Aug 30.
    const history: TimesViewHistoryRow[] = [
      row("swim-3", "2026-09-14", 3480, "34.80", true),
      row("swim-2", "2026-09-14", 3500, "35.00", false),
      row("swim-1", "2026-08-30", 3560, "35.60", false),
    ];

    const { container } = render(
      <TimesPanel
        swimmer={SWIMMER}
        timesView={{ ok: true, data: viewOf(history) }}
        golfScore={{ ok: true, data: EMPTY_GOLF }}
      />,
    );

    const circles = container.querySelectorAll("svg circle");
    expect(circles.length).toBe(3);
  });

  it("PB and non-PB points render at the same radius; only the fill differs", () => {
    // Two swims, the newer one is the PB.
    const history: TimesViewHistoryRow[] = [
      row("swim-2", "2026-09-14", 3480, "34.80", true),
      row("swim-1", "2026-08-30", 3560, "35.60", false),
    ];

    const { container } = render(
      <TimesPanel
        swimmer={SWIMMER}
        timesView={{ ok: true, data: viewOf(history) }}
        golfScore={{ ok: true, data: EMPTY_GOLF }}
      />,
    );

    const circles = Array.from(container.querySelectorAll("svg circle"));
    expect(circles.length).toBe(2);
    // Same radius for every swim — PB does not get a size bump.
    const radii = circles.map((circle) => circle.getAttribute("r"));
    expect(new Set(radii).size).toBe(1);

    // PB fills with the gold token; other swims stay hollow against the section.
    const pbCircle = circles.find((circle) =>
      circle.getAttribute("aria-label")?.includes("personal best"),
    );
    const otherCircle = circles.find((circle) => circle !== pbCircle);
    expect(pbCircle?.getAttribute("fill")).toBe("var(--color-pb)");
    expect(otherCircle?.getAttribute("fill")).toBe("var(--color-section)");
  });

  it("marks only the current personal best, not earlier ones or a later tie", () => {
    // The server flags every swim that was a best on its day.
    const history: TimesViewHistoryRow[] = [
      row("swim-4", "2026-10-12", 3480, "34.80", false),
      row("swim-3", "2026-09-28", 3480, "34.80", true),
      row("swim-2", "2026-09-14", 3520, "35.20", true),
      row("swim-1", "2026-08-30", 3560, "35.60", true),
    ];

    const { container } = render(
      <TimesPanel
        swimmer={SWIMMER}
        timesView={{ ok: true, data: viewOf(history) }}
        golfScore={{ ok: true, data: EMPTY_GOLF }}
      />,
    );

    const gold = Array.from(container.querySelectorAll("svg circle")).filter(
      (circle) => circle.getAttribute("fill") === "var(--color-pb)",
    );
    expect(gold.map((circle) => circle.getAttribute("aria-label"))).toEqual([
      "Meet, Sep 28: 34.80 seconds, personal best",
    ]);
  });
});
