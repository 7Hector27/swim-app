import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { CoachTimesBoardResponse, TimesBoardBest } from "@swim-app/shared";

const { mockPush, searchParamsRef } = vi.hoisted(() => ({
  mockPush: vi.fn(),
  searchParamsRef: { current: new URLSearchParams("tab=times") },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/coach/meets",
  useSearchParams: () => searchParamsRef.current,
}));

import TimesPanel from "../TimesPanel";

const USA = { id: "00000000-0000-0000-0000-00000000aaaa", key: "usa-swimming", name: "USA Swimming Motivational" };
const ISL = { id: "00000000-0000-0000-0000-00000000bbbb", key: "isl", name: "Irvine Swim League Champs" };
const GIRLS = { key: "female:9-10", label: "Girls 9-10" };

function swimmer(index: number, overrides: Partial<TimesBoardBest> = {}): TimesBoardBest {
  return {
    swimmerId: `swimmer-${index}`,
    firstName: `Swimmer${index}`,
    lastName: "Tester",
    age: 9,
    ageGroup: GIRLS,
    eventDistance: 50,
    eventStroke: "free",
    course: "scy",
    timeHundredths: 3400 + index * 10,
    meetName: "Winter Meet 2",
    swumOn: "2026-12-30",
    cutName: "A",
    nextCut: { name: "AA", secondsAway: index * 0.1, progressPercent: 60 },
    ...overrides,
  };
}

function board(overrides: Partial<CoachTimesBoardResponse> = {}): CoachTimesBoardResponse {
  return {
    filters: {
      standardSets: [ISL, USA],
      leagues: [
        { key: "all", label: "Everyone", swimmerCount: 12 },
        { key: "club", label: "Club Swim", swimmerCount: 5 },
        { key: "summer_league", label: "Seahawks", swimmerCount: 0 },
      ],
      selectedLeague: "all",
      selectedRange: "3m",
    },
    set: { ...USA, kind: "levels" },
    summary: {
      newCuts: { cutCount: 38, swimmerCount: 21 },
      withinOneSecondCount: 1,
      mostRecentMeetPbs: { meetId: USA.id, meetName: "Winter Meet 2", pbCount: 4 },
    },
    ageGroups: [GIRLS],
    bests: Array.from({ length: 12 }, (_, index) => swimmer(index + 1)),
    recentNewCuts: [],
    agingUpSoon: [],
    ...overrides,
  };
}

function show(overrides: Partial<CoachTimesBoardResponse> = {}) {
  return render(
    <TimesPanel result={{ ok: true, data: board(overrides) }} todayIso="2026-12-30" />,
  );
}

function pushedQuery(): URLSearchParams {
  const [url] = mockPush.mock.lastCall as [string];
  return new URLSearchParams(url.split("?")[1]);
}

beforeEach(() => {
  mockPush.mockClear();
  searchParamsRef.current = new URLSearchParams("tab=times&course=lcm");
});

describe("Times tab controls", () => {
  it("keeps the tab and the other filters when one changes", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Club Swim" }));
    expect(pushedQuery().toString()).toBe("tab=times&course=lcm&league=club");

    fireEvent.change(screen.getByLabelText("Cut set"), { target: { value: "isl" } });
    expect(pushedQuery().get("set")).toBe("isl");

    fireEvent.change(screen.getByLabelText("Team progress range"), { target: { value: "all" } });
    expect(pushedQuery().get("range")).toBe("all");
  });

  it("can't switch to a club with no swimmers", () => {
    show();
    expect(screen.getByRole("button", { name: "Seahawks" })).toBeDisabled();
  });

  it("links to the same set on the Cuts tab", () => {
    show();
    const href = screen.getByRole("link", { name: "See the cut times" }).getAttribute("href")!;
    const query = new URLSearchParams(href.split("?")[1]);
    expect(query.get("tab")).toBe("cuts");
    expect(query.get("set")).toBe("usa-swimming");
  });
});

describe("Team progress", () => {
  it("shows the three numbers with their labels", () => {
    show();
    const card = screen.getByRole("region", { name: "Team progress" });
    const stats = within(card).getAllByRole("listitem").map((item) => item.textContent);
    expect(stats).toEqual([
      "38new cuts across 21 swimmers",
      "1swimmer within 1 second of a cut",
      "4PBs at Winter Meet 2",
    ]);
    expect(within(card).getByLabelText("Team progress range")).toHaveValue("3m");
  });
});

describe("Closest to a cut", () => {
  it("shows ten rows, then the rest", () => {
    show();
    const table = screen.getByRole("table", { name: "Closest to a cut" });
    expect(within(table).getAllByRole("row")).toHaveLength(11);
    expect(screen.getByText("Showing 10 of 12")).toBeInTheDocument();
    expect(screen.getByText("Showing 6 of 12")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(within(table).getAllByRole("row")).toHaveLength(13);
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("shows the gap and opens the swimmer's Times tab", () => {
    show({
      bests: [swimmer(1, { cutName: null, nextCut: { name: "B", secondsAway: 2.08, progressPercent: 90 } })],
    });
    const row = within(screen.getByRole("table", { name: "Closest to a cut" })).getAllByRole("row")[1]!;
    expect(within(row).getByText("2.08 to B")).toBeInTheDocument();
    expect(within(row).getByText("No cut")).toBeInTheDocument();
    expect(within(row).getByRole("link")).toHaveAttribute("href", "/coach/swimmers/swimmer-1?tab=times");
  });

  it("says when a search finds nobody", () => {
    show();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zoe" } });
    expect(screen.getByText('No swimmers match "zoe" here.')).toBeInTheDocument();
  });
});

describe("Best times", () => {
  it("ranks the group and keeps the rank in a search", () => {
    show({
      bests: [
        swimmer(1),
        swimmer(2, { cutName: "AAAA", nextCut: null }),
        swimmer(3, { cutName: null, nextCut: null }),
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "Best times" }));
    const table = screen.getByRole("table", { name: "Best times" });
    expect(
      screen.getByText("Showing 3 of 3 swimmers with a time in the 50 Free in this age group and course"),
    ).toBeInTheDocument();
    expect(within(table).getByText("Top cut")).toBeInTheDocument();
    expect(within(table).getByText("No cuts for this event")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "swimmer3" } });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(2);
    expect(within(rows[1]!).getAllByRole("cell")[0]).toHaveTextContent("3");
    expect(screen.queryByText(/with a time in the/)).not.toBeInTheDocument();
  });
});

describe("Side cards", () => {
  it("shows a quiet note when they are empty", () => {
    show();
    expect(screen.getByText("No new cuts in this range.")).toBeInTheDocument();
    expect(screen.getByText("No swimmers age up in the next 60 days.")).toBeInTheDocument();
  });

  it("lists new cuts and birthdays", () => {
    show({
      recentNewCuts: [
        {
          swimId: "swim",
          swimmerId: "nina",
          firstName: "Nina",
          lastName: "Alvarez",
          eventDistance: 50,
          eventStroke: "free",
          swumOn: "2026-12-30",
          cutName: "AAA",
        },
      ],
      agingUpSoon: [
        {
          swimmerId: "lily",
          firstName: "Lily",
          lastName: "Marsh",
          birthday: "2027-02-01",
          nextAgeGroupLabel: "Girls 11-12",
          note: "Get BB in 50 Back before then",
        },
      ],
    });
    expect(screen.getByText("New AAA")).toBeInTheDocument();
    expect(screen.getByText("50 Free, Dec 30")).toBeInTheDocument();
    expect(
      screen.getByText("Girls 11-12 on Feb 1, 2027. Get BB in 50 Back before then."),
    ).toBeInTheDocument();
  });
});
