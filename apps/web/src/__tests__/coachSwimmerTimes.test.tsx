import { fireEvent, render, screen, within } from "@testing-library/react";
import type { GolfScoreTrend } from "@swim-app/shared";
import { beforeAll, describe, expect, it, vi } from "vitest";

const { searchParams } = vi.hoisted(() => ({ searchParams: { value: "" } }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(searchParams.value),
}));
vi.mock("../content/CoachSwimmerDetailContent/actions", () => ({
  addSwimForSwimmer: vi.fn(),
  deleteSwimForSwimmer: vi.fn(),
  editSwimForSwimmer: vi.fn(),
}));

import {
  chartScale,
  formatScoreTick,
  formatTimeTick,
  showsDateLabel,
} from "../content/CoachSwimmerDetailContent/times/chartScale";
import { droppedSinceFirst, timedSwims } from "../content/CoachSwimmerDetailContent/times/swims";
import TimesTab from "../content/CoachSwimmerDetailContent/tabs/TimesTab";
import { cutTagLabel, eventCuts } from "../lib/eventCuts";
import { fiftyBackDqOnlyCard, fiftyFreeCard, timesViewFixture, usaSetSummary } from "./timesViewFixture";

const GOLF: GolfScoreTrend = {
  skillSlug: "free-golf-score",
  skillName: "Golf score",
  byCategory: [
    {
      category: "push_off_in_water",
      // Entered late: the older evaluation was typed in last.
      points: [
        golfPoint("2026-12-16", "2026-12-16T18:00:00.000Z", 18, 10, 3),
        golfPoint("2026-10-20", "2026-12-17T18:00:00.000Z", 21, 11, 2),
      ],
      ageBands: { bandCount: 12, p25: 27, p50: 29, p75: 31 },
    },
  ],
};

function golfPoint(
  sessionDate: string,
  ratedAt: string,
  timeSeconds: number,
  strokeCountValue: number,
  grade: number,
) {
  return {
    sessionDate,
    ratedAt,
    timeSeconds,
    strokeCountValue,
    grade,
    sessionId: "ssss0000-0000-0000-0000-000000000011",
  };
}

function renderTab(overrides: Partial<React.ComponentProps<typeof TimesTab>> = {}) {
  render(
    <TimesTab
      swimmer={{ id: "swimmer-1", firstName: "Lily", sex: "female" }}
      swims={[]}
      personalBests={[]}
      meets={[]}
      timesView={timesViewFixture}
      golfTrends={[GOLF]}
      swimsFailed={false}
      meetsFailed={false}
      golfFailed={false}
      {...overrides}
    />,
  );
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

describe("TimesTab", () => {
  it("shows each best with its cut tag and the time dropped", () => {
    renderTab();
    const card = screen.getByRole("button", { name: /50 Free/ });
    expect(card).toHaveTextContent("34.12");
    expect(card).toHaveTextContent("B · 0.12s to BB");
    expect(card).toHaveTextContent("2.68s");
  });

  it("draws only the current and the next cut, and names the source", () => {
    renderTab();
    const progression = within(screen.getByRole("region", { name: "Time progression" }));
    expect(progression.getByText("Next cut · BB 34.00 · 0.12s to go")).toBeInTheDocument();
    expect(progression.getByText("Current cut · B 36.00")).toBeInTheDocument();
    expect(progression.queryByText(/32\.00/)).toBeNull();
    expect(progression.getByText("USA Swimming")).toBeInTheDocument();
  });

  it("tags disqualified swims as not counted", () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: /50 Back/ }));
    const history = within(screen.getByRole("region", { name: "Meet history" }));
    expect(history.getByText("DQ")).toBeInTheDocument();
    expect(history.getByText("not counted")).toBeInTheDocument();
    expect(screen.getByText(/Disqualified swims don't count/)).toBeInTheDocument();
  });

  it("opens the time standards with the full ladder", () => {
    renderTab();
    fireEvent.click(screen.getAllByRole("button", { name: /View time standards/ })[0]!);
    const sheet = within(screen.getByRole("dialog", { name: "Time standards" }));
    expect(sheet.getByText("What her cuts are measured against")).toBeInTheDocument();
    expect(sheet.getByText("50 Free ladder")).toBeInTheDocument();
    expect(sheet.getByText("PB 34.12 · B reached · 0.12s to BB")).toBeInTheDocument();
    expect(sheet.getByRole("columnheader", { name: "AA" })).toBeInTheDocument();
    expect(sheet.getByText(/Sep 2024 to Aug 2028/)).toBeInTheDocument();
    expect(sheet.getByText(/Her age group is based on her age today/)).toBeInTheDocument();
  });

  it("orders golf scores by evaluation date and compares with the age group", () => {
    renderTab();
    const golf = within(screen.getByRole("region", { name: "Golf score" }));
    expect(golf.getByText("Latest · Dec 16")).toBeInTheDocument();
    expect(golf.getByText("4.0 since Oct 20")).toBeInTheDocument();
    expect(golf.getByText("Better than the age group middle")).toBeInTheDocument();
    expect(golf.getByText(/12 swimmers in her age group/)).toBeInTheDocument();
  });

  it("writes golf scores of 60 or more as scores, not clock times", () => {
    const trend = GOLF.byCategory[0]!;
    const points = [
      golfPoint("2026-12-16", "2026-12-16T18:00:00.000Z", 44, 22, 1),
      golfPoint("2026-10-20", "2026-10-20T18:00:00.000Z", 48, 24, 1),
    ];
    renderTab({ golfTrends: [{ ...GOLF, byCategory: [{ ...trend, points, ageBands: null }] }] });
    const chart = screen.getByRole("img", { name: /golf scores/ });
    expect(chart).toHaveTextContent("70");
    expect(chart.textContent).not.toContain(":10");
  });

  it("opens the add form each time the header menu asks for it", () => {
    searchParams.value = "tab=times";
    const replaceState = vi.spyOn(window.history, "replaceState");
    const makeTab = () => (
      <TimesTab
        swimmer={{ id: "swimmer-1", firstName: "Lily", sex: "female" }}
        swims={[]}
        personalBests={[]}
        meets={[]}
        timesView={timesViewFixture}
        golfTrends={[]}
        swimsFailed={false}
        meetsFailed={false}
        golfFailed={false}
      />
    );
    const { rerender } = render(makeTab());
    expect(screen.getByRole("button", { name: "+ Add time" })).toBeInTheDocument();
    searchParams.value = "tab=times&add=1";
    rerender(makeTab());
    expect(screen.queryByRole("button", { name: "+ Add time" })).toBeNull();
    expect(replaceState).toHaveBeenCalledWith(null, "", "/coach/swimmers/swimmer-1?tab=times");
    replaceState.mockRestore();
    searchParams.value = "";
  });

  it("keeps the add form closed when the meets couldn't load", () => {
    searchParams.value = "tab=times&add=1";
    renderTab({ meetsFailed: true });
    expect(screen.getByText(/Adding a time is unavailable/)).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: /meet/i })).toBeNull();
    expect(document.querySelector("form")).toBeNull();
    searchParams.value = "";
  });

  it("leaves golf out when nothing was scored", () => {
    renderTab({ golfTrends: [] });
    expect(screen.queryByRole("region", { name: "Golf score" })).toBeNull();
  });
});

describe("eventCuts", () => {
  it("has no cuts without a time", () => {
    expect(eventCuts(fiftyBackDqOnlyCard, [usaSetSummary])).toBeNull();
  });

  it("falls back to a qualifying set when the levels set has no cut", () => {
    const islSet = { ...usaSetSummary, id: "isl-id", key: "isl", kind: "qualifying" as const };
    const chip = fiftyFreeCard.perSet[0]!;
    const event = {
      ...fiftyFreeCard,
      perSet: [
        { ...chip, hasCut: false, ladder: [] },
        {
          ...chip,
          setId: "isl-id",
          setKind: "qualifying" as const,
          ladder: [{ levelName: "ISL Champs", cutHundredths: 3500, cutString: "35.00" }],
        },
      ],
    };
    const cuts = eventCuts(event, [usaSetSummary, islSet])!;
    expect(cuts.set.key).toBe("isl");
    expect(cutTagLabel(cuts)).toBe("ISL Champs");
  });
});

describe("times helpers", () => {
  it("keeps only swims that count, oldest first", () => {
    expect(timedSwims(fiftyFreeCard.history).map((swim) => swim.swimId)).toEqual([
      "swim-1",
      "swim-2",
      "swim-3",
    ]);
    expect(timedSwims(fiftyBackDqOnlyCard.history)).toEqual([]);
    expect(droppedSinceFirst(fiftyFreeCard)).toBeCloseTo(2.68);
  });

  it("scales a flat series into the middle and writes minutes", () => {
    const flat = chartScale([28, 28]);
    expect(flat.min).toBeLessThan(28);
    expect(flat.max).toBeGreaterThan(28);
    expect(formatTimeTick(65, 5)).toBe("1:05");
    expect(formatTimeTick(21.5, 0.5)).toBe("21.5");
  });

  it("keeps half seconds past a minute, so no two labels match", () => {
    const labels = [59.5, 60, 60.5, 119.5, 120].map((value) => formatTimeTick(value, 0.5));
    expect(labels).toEqual(["59.5", "1:00.0", "1:00.5", "1:59.5", "2:00.0"]);
    expect(formatScoreTick(65, 5)).toBe("65");
  });

  it("always labels the newest date", () => {
    expect([0, 1, 2, 3, 4].filter((index) => showsDateLabel(index, 5, 3))).toEqual([0, 2, 4]);
  });
});
