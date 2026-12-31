import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicLeaderboardBoardsResponse } from "@swim-app/shared";

const navigation = vi.hoisted(() => ({ rerender: () => {} }));

vi.mock("next/navigation", () => ({
  usePathname: () => "/leaderboard",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

import LinkedLeaderboards from "@/content/LeaderboardLandingContent/LinkedLeaderboards";

type Board = PublicLeaderboardBoardsResponse["boards"][number];
type List = Board["lists"][number];

function list(eventDistance: number, group: List["group"], course: List["course"] = "scy"): List {
  return {
    course,
    eventDistance,
    eventStroke: "free",
    group,
    hasFlags: false,
    rows: [1, 2, 3].map((rank) => ({
      rank,
      firstName: `Name${rank}`,
      lastInitial: "S",
      ageGroup: group?.ageGroup ?? "9-10",
      sex: group?.sex ?? "female",
      time: "40.00",
      cut: null,
      percentPastCut: null,
      percentToFirstCut: null,
      lanePosition: 0.5,
    })),
  };
}

const YOUNGER = { sex: "female", ageGroup: "7-8" } as const;
const OLDER = { sex: "male", ageGroup: "9-10" } as const;
const BOARDS: Board[] = [
  { id: "master", lists: [list(50, null), list(100, null)] },
  { id: "club", lists: [list(25, YOUNGER), list(50, YOUNGER), list(100, YOUNGER), list(25, OLDER)] },
];

function open(search: string, boards = BOARDS) {
  window.history.replaceState(null, "", `/leaderboard${search}`);
  const page = () => (
    <LinkedLeaderboards boards={boards} fallbackBoardId="master" heading={<h1>Leaderboards</h1>} />
  );
  const { rerender } = render(page());
  navigation.rerender = () => rerender(page());
}

// Next re-renders on replaceState; the mock needs a nudge.
function press(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
  act(() => navigation.rerender());
}

function pickCourse(course: string) {
  fireEvent.change(screen.getByRole("combobox", { name: "Course" }), { target: { value: course } });
  act(() => navigation.rerender());
}

function pressed(group: string): string | null {
  return screen
    .getByRole("group", { name: group })
    .querySelector('[aria-pressed="true"]')!.textContent;
}

beforeEach(() => window.history.replaceState(null, "", "/leaderboard"));
afterEach(cleanup);

describe("leaderboard address", () => {
  it("opens the board, age group and event a link names", () => {
    open("?board=club&group=male-9-10&event=25-free");
    expect(pressed("Leaderboard")).toBe("Club Swim");
    expect(pressed("Event")).toBe("25 Free");
    expect(screen.getByRole("combobox", { name: "Age group" })).toHaveProperty("value", "male|9-10");
  });

  it("leaves the address alone until something is picked", () => {
    open("");
    expect(window.location.search).toBe("");
    press("100 Free");
    expect(window.location.search).toBe("?board=master&event=100-free");
  });

  it("names the age group shown when switching boards", () => {
    open("");
    press("Club Swim");
    expect(window.location.search).toBe("?board=club&group=female-7-8&event=50-free");
  });

  it("brings back an age group and event the other board doesn't have", () => {
    open("?board=club&group=male-9-10&event=25-free");
    press("Everyone");
    expect(window.location.search).toBe("?board=master&event=50-free");
    press("Club Swim");
    expect(window.location.search).toBe("?board=club&group=male-9-10&event=25-free");
  });

  it("brings back an event the other course doesn't have", () => {
    open("", [{ id: "master", lists: [list(50, null), list(100, null), list(50, null, "lcm")] }]);
    press("100 Free");
    pickCourse("lcm");
    expect(window.location.search).toBe("?board=master&course=lcm&event=50-free");
    pickCourse("scy");
    expect(window.location.search).toBe("?board=master&course=scy&event=100-free");
  });

  it("forgets earlier picks when a link changes the address", () => {
    open("?board=club&group=male-9-10&event=25-free");
    press("Everyone");
    window.history.replaceState(null, "", "/leaderboard?board=club&group=female-7-8&event=100-free");
    act(() => navigation.rerender());
    press("25 Free");
    expect(window.location.search).toBe("?board=club&group=female-7-8&event=25-free");
  });

  it("names the course only when there is a choice", () => {
    open("?course=lcm", [{ id: "master", lists: [list(50, null), list(50, null, "lcm"), list(100, null, "lcm")] }]);
    press("100 Free");
    expect(window.location.search).toBe("?board=master&course=lcm&event=100-free");
  });

  it("falls back when the link names things that don't exist", () => {
    open("?board=nope&group=x&event=--");
    expect(pressed("Leaderboard")).toBe("Everyone");
    expect(pressed("Event")).toBe("50 Free");
  });
});
