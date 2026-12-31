import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { StandardsAdminGridResponse, StandardsAdminSetSummary } from "@swim-app/shared";

const { mockPush } = vi.hoisted(() => ({ mockPush: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/coach/meets",
  useSearchParams: () => new URLSearchParams("tab=cuts&league=club"),
}));

import { currentSets, resolveCutsSelection } from "../cutsHelpers";
import CutsPanel from "../CutsPanel";

const TEN = { id: "ten", key: "10-under", label: "10 & under", minAge: null, maxAge: 10, displayOrder: 1 };
const ELEVEN = { id: "eleven", key: "11-12", label: "11-12", minAge: 11, maxAge: 12, displayOrder: 2 };
const LEVELS = ["B", "BB", "A"].map((name, index) => ({ id: name, name, displayOrder: index + 1 }));
const USA: StandardsAdminSetSummary = {
  id: "usa",
  key: "usa-swimming",
  name: "USA Swimming Motivational",
  kind: "levels",
  validFrom: "2024-09-01",
  validTo: "2028-08-31",
  availableCourses: ["lcm", "scy"],
  ageGroups: [TEN, ELEVEN],
  levels: LEVELS,
};
const ISL: StandardsAdminSetSummary = {
  ...USA,
  id: "isl",
  key: "isl",
  name: "Irvine Swim League Champs",
  kind: "qualifying",
  availableCourses: ["scy"],
  ageGroups: [{ ...ELEVEN, id: "nine", key: "9-10", label: "9-10", minAge: 9, maxAge: 10 }],
  levels: [LEVELS[0]!],
};

function grid(set: StandardsAdminSetSummary): StandardsAdminGridResponse {
  return {
    set,
    ageGroup: set.ageGroups[0]!,
    course: "scy",
    sex: "female",
    levels: set.levels,
    rows: (["free", "back"] as const).map((stroke) => ({
      eventDistance: 50,
      eventStroke: stroke,
      eventLabel: stroke === "free" ? "50 Free" : "50 Back",
      cellsByLevelId: Object.fromEntries(
        set.levels.map((level) => [
          level.id,
          {
            id: `${stroke}-${level.id}`,
            levelId: level.id,
            levelName: level.name,
            cutTimeHundredths: 4000,
            cutTimeString: `${stroke} ${level.name}`,
          },
        ]),
      ),
    })),
  };
}

function show(set = USA, ageGroup = "9-10") {
  return render(
    <CutsPanel
      setsResult={{ ok: true, data: { sets: [ISL, USA] } }}
      selection={resolveCutsSelection([ISL, USA], { set: set.key, ageGroup })}
      gridResult={{ ok: true, data: grid(set) }}
    />,
  );
}

beforeEach(() => mockPush.mockClear());

describe("resolveCutsSelection", () => {
  it("opens on USA Swimming in yards", () => {
    expect(resolveCutsSelection([ISL, USA], {})).toMatchObject({
      set: { key: "usa-swimming" },
      ageGroup: { key: "5-6", standard: { id: "ten" } },
      course: "scy",
      sex: "female",
    });
  });

  it("keeps the age group across sets and swaps a course the set doesn't have", () => {
    expect(
      resolveCutsSelection([ISL, USA], { set: "isl", ageGroup: "9-10", course: "lcm", sex: "male" }),
    ).toMatchObject({ ageGroup: { standard: { id: "nine" } }, course: "scy", sex: "male" });
  });

  it("is null without any sets", () => {
    expect(resolveCutsSelection([], {})).toBeNull();
  });
});

describe("currentSets", () => {
  const older = { ...USA, id: "older", validFrom: "2021-09-01", validTo: "2024-08-31" };
  const upcoming = { ...USA, id: "upcoming", validFrom: "2028-09-01", validTo: "2032-08-31" };

  it("keeps the one valid today for each key", () => {
    const ids = currentSets([ISL, older, USA, upcoming], "2026-12-30").map((set) => set.id);
    expect(ids).toEqual(["isl", "usa"]);
  });

  it("keeps the newest when none is valid", () => {
    expect(currentSets([older, USA], "2035-01-01").map((set) => set.id)).toEqual(["usa"]);
  });
});

describe("Cuts tab", () => {
  it("names the group, its dates and the shared 10 & under cuts", () => {
    show();
    expect(screen.getByRole("heading", { name: "Girls 9-10, SCY" })).toBeInTheDocument();
    expect(screen.getByText("Valid Sep 1, 2024 to Aug 31, 2028")).toBeInTheDocument();
    expect(
      screen.getByText(/USA Swimming uses its 10 & under cuts for this age group\./),
    ).toBeInTheDocument();
  });

  it("leaves the note out when the set has its own cuts for the group", () => {
    show(ISL);
    expect(screen.getByText("The one cut time for each event.")).toBeInTheDocument();
    expect(screen.queryByText(/uses its/)).not.toBeInTheDocument();
  });

  it("has nothing to edit", () => {
    show();
    const table = screen.getByRole("grid");
    expect(within(table).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText(/tap a time/i)).not.toBeInTheDocument();
    expect(
      screen.getByText("Cut times come from the published standards and can't be changed here."),
    ).toBeInTheDocument();
  });

  it("keeps the tab and the Times filters when a filter changes", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Boys" }));
    expect(mockPush).toHaveBeenLastCalledWith("/coach/meets?tab=cuts&league=club&sex=male", {
      scroll: false,
    });
    fireEvent.change(screen.getByLabelText("Cut set"), { target: { value: "isl" } });
    expect(mockPush).toHaveBeenLastCalledWith("/coach/meets?tab=cuts&league=club&set=isl", {
      scroll: false,
    });
  });
});

describe("Cuts table highlight", () => {
  const cell = (name: string) => screen.getByRole("gridcell", { name });

  it("lights up the row and column under the pointer", () => {
    show();
    fireEvent.pointerEnter(cell("back BB"));
    expect(cell("back BB")).toHaveClass("bg-accent", "rounded-md");
    expect(cell("back A")).toHaveClass("bg-accent/10");
    expect(cell("free BB")).toHaveClass("bg-accent/10");
    expect(cell("free A")).not.toHaveClass("bg-accent/10");

    fireEvent.pointerLeave(screen.getByRole("grid"));
    expect(cell("back BB")).not.toHaveClass("bg-accent");
  });

  it("does the same for the keyboard, with one tab stop", () => {
    show();
    const tabStops = () =>
      screen.getAllByRole("gridcell").filter((option) => option.tabIndex === 0);
    expect(tabStops()).toEqual([cell("free B")]);

    cell("free B").focus();
    fireEvent.keyDown(cell("free B"), { key: "ArrowRight" });
    fireEvent.keyDown(cell("free BB"), { key: "ArrowDown" });
    expect(cell("back BB")).toHaveFocus();
    expect(cell("back BB")).toHaveClass("bg-accent");
    expect(tabStops()).toEqual([cell("back BB")]);

    // A mouse passing over doesn't lose the keyboard's place.
    fireEvent.pointerEnter(cell("free A"));
    expect(cell("back BB")).not.toHaveClass("bg-accent");
    fireEvent.pointerLeave(screen.getByRole("grid"));
    expect(cell("back BB")).toHaveClass("bg-accent");

    fireEvent.keyDown(cell("back BB"), { key: "ArrowDown" });
    expect(cell("back BB")).toHaveFocus();
  });
});
