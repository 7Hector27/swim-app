import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { StandardsAdminGridResponse, StandardsAdminSetSummary, StandardsByAgeGroupResponse } from "@swim-app/shared";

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

const NINE = ISL.ageGroups[0]!;
const SEVEN = { ...NINE, id: "seven", key: "7-8", label: "7-8", minAge: 7, maxAge: 8 };

function allAges(): StandardsByAgeGroupResponse {
  const row = (eventLabel: string, cutTimeByAgeGroupId: Record<string, string>) => ({
    eventDistance: 50,
    eventStroke: "free" as const,
    eventLabel,
    cutTimeByAgeGroupId,
  });
  return {
    course: "scy",
    ageGroups: [SEVEN, NINE],
    rows: {
      female: [row("25 Free", { seven: "19.50" }), row("50 Free", { seven: "45.90", nine: "39.00" })],
      male: [row("25 Free", { seven: "18.50" })],
    },
  };
}

function show(set = USA, wanted: { ageGroup?: string; sex?: string } = { ageGroup: "9-10" }) {
  const selection = resolveCutsSelection([ISL, USA], { set: set.key, ...wanted })!;
  return render(
    <CutsPanel
      setsResult={{ ok: true, data: { sets: [ISL, USA] } }}
      shown={{
        selection,
        cuts:
          set.kind === "qualifying"
            ? { kind: "qualifying", result: { ok: true, data: allAges() } }
            : { kind: "levels", result: { ok: true, data: grid(set) } },
      }}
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
    show(USA, { ageGroup: "11-12" });
    expect(screen.getByRole("heading", { name: "Girls 11-12, SCY" })).toBeInTheDocument();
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

describe("a set with one qualifying time per event", () => {
  const girlsTable = () => screen.getByRole("grid", { name: "Girls, SCY qualifying times" });

  it("shows every age group for girls, then boys, without the age group filter", () => {
    show(ISL);
    expect(screen.queryByLabelText("Age group")).not.toBeInTheDocument();
    expect(screen.getAllByRole("grid").map((table) => table.querySelector("caption")?.textContent)).toEqual([
      "Girls, SCY qualifying times",
      "Boys, SCY qualifying times",
    ]);
    const headings = within(girlsTable()).getAllByRole("columnheader");
    expect(headings.map((heading) => heading.textContent)).toEqual(["Event", "7-8", "9-10"]);
    expect(screen.getAllByText(/can't be changed here/)).toHaveLength(1);
  });

  it("leaves an age group blank where it doesn't swim the event", () => {
    show(ISL);
    const blank = within(girlsTable()).getAllByRole("gridcell")[1]!;
    expect(blank).toHaveTextContent("Not swum");

    // No time to point at, so hovering it lights up nothing.
    fireEvent.pointerEnter(within(girlsTable()).getByRole("gridcell", { name: "19.50" }));
    fireEvent.pointerEnter(blank);
    expect(girlsTable().querySelector(".bg-accent")).toBeNull();
    // Keyboard focus still shows where it is, without a solid empty square.
    act(() => blank.focus());
    expect(blank).toHaveClass("bg-accent/10");
    expect(blank).not.toHaveClass("bg-accent");
  });

  it("lights up only the table under the pointer", () => {
    show(ISL);
    const cell = within(girlsTable()).getByRole("gridcell", { name: "39.00" });
    fireEvent.pointerEnter(cell);
    expect(cell).toHaveClass("bg-accent", "rounded-md");
    const boys = screen.getByRole("grid", { name: "Boys, SCY qualifying times" });
    expect(boys.querySelector('[class*="bg-accent"]')).toBeNull();
  });

  it("shows phones the picked one, with tiles only for times that exist", () => {
    show(ISL, { sex: "male" });
    const boys = screen.getByRole("region", { name: "Boys" });
    expect(boys).not.toHaveClass("hidden");
    expect(screen.getByRole("region", { name: "Girls" })).toHaveClass("hidden", "tablet:block");
    expect(within(boys).getByText("1 age group")).toBeInTheDocument();
    expect(within(boys).getAllByRole("term")).toHaveLength(1);
    expect(screen.getByRole("group", { name: "Girls or boys" }).parentElement).toHaveClass("tablet:hidden");
  });
});
