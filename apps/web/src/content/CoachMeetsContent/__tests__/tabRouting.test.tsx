import { vi, describe, it, expect, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const { mockReplace, mockPush, searchParamsRef } = vi.hoisted(() => ({
  mockReplace: vi.fn(),
  mockPush: vi.fn(),
  searchParamsRef: { current: new URLSearchParams() },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush, refresh: vi.fn() }),
  usePathname: () => "/coach/meets",
  useSearchParams: () => searchParamsRef.current,
}));

// Stub every panel — this test is about the /coach/meets shell (tab
// routing, filter preservation across tabs, lazy mount). Panel internals
// pull in server actions and fetchers that would need deep mocking.
vi.mock("../MeetsPanel", () => ({
  default: () => <div data-testid="meets-body">meets</div>,
}));
vi.mock("../TimesPanel", () => ({
  default: () => <div data-testid="times-body">times</div>,
}));
vi.mock("../CutsPanel", () => ({
  default: () => <div data-testid="cuts-body">cuts</div>,
}));
vi.mock("../LeaderboardsPanel", () => ({
  default: () => <div data-testid="leaderboards-body">leaderboards</div>,
}));

import CoachMeetsContent from "../CoachMeetsContent";

const baseProps = {
  meets: [],
  times: { result: { ok: false as const, status: 500 } },
  cuts: {
    setsResult: { ok: false as const, status: 500 },
    gridResult: null,
    activeSetId: null,
    activeCourse: "scy" as const,
    activeAgeGroupId: null,
    activeSex: "female" as const,
  },
  todayIso: "2026-12-30",
  leaderboards: null,
};

function renderShell(initial = "") {
  searchParamsRef.current = new URLSearchParams(initial);
  mockReplace.mockClear();
  mockPush.mockClear();
  return render(<CoachMeetsContent {...baseProps} />);
}

beforeEach(() => {
  mockReplace.mockClear();
  mockPush.mockClear();
});

describe("CoachMeetsContent — tab shell", () => {
  it("renders the Meets heading plus all four tabs", () => {
    renderShell();
    expect(
      screen.getByRole("heading", { name: "Meets" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Meets" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Times" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Cuts" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Leaderboards" })).toBeInTheDocument();
  });

  it("defaults to the Meets tab when no ?tab is present", () => {
    renderShell();
    expect(screen.getByRole("tab", { name: "Meets" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByTestId("meets-body")).toBeInTheDocument();
  });

  it("falls back to Meets for an unknown ?tab value", () => {
    renderShell("tab=lolwut");
    expect(screen.getByRole("tab", { name: "Meets" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it.each([
    ["tab=times", "Times", "times-body"],
    ["tab=cuts", "Cuts", "cuts-body"],
    ["tab=leaderboards", "Leaderboards", "leaderboards-body"],
  ])("selects the right tab for ?%s", (query, tabName, bodyTestId) => {
    renderShell(query);
    expect(screen.getByRole("tab", { name: tabName })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByTestId(bodyTestId)).toBeInTheDocument();
  });

  it("lazy-mounts: inactive panels are not in the DOM until first activated", () => {
    renderShell();
    expect(screen.getByTestId("meets-body")).toBeInTheDocument();
    expect(screen.queryByTestId("times-body")).not.toBeInTheDocument();
    expect(screen.queryByTestId("cuts-body")).not.toBeInTheDocument();
    expect(screen.queryByTestId("leaderboards-body")).not.toBeInTheDocument();
  });

  it("clicking a non-default tab replaces the URL with ?tab=<key>", () => {
    renderShell();
    fireEvent.click(screen.getByRole("tab", { name: "Times" }));
    expect(mockReplace).toHaveBeenLastCalledWith("/coach/meets?tab=times", {
      scroll: false,
    });
  });

  it("clicking Meets from another tab drops the ?tab param", () => {
    renderShell("tab=cuts");
    fireEvent.click(screen.getByRole("tab", { name: "Meets" }));
    expect(mockReplace).toHaveBeenLastCalledWith("/coach/meets", {
      scroll: false,
    });
  });
});

describe("CoachMeetsContent — filters survive tab switches", () => {
  // The Times (league, set) and Cuts (setId, course, ageGroupId, sex)
  // filters all share the URL with ?tab=. Switching tabs must only touch
  // the `tab` key — the sister-tab's filter params stay put so the user
  // doesn't lose their view.

  it("switching Times -> Cuts keeps a Times league filter", () => {
    renderShell("tab=times&league=club");
    fireEvent.click(screen.getByRole("tab", { name: "Cuts" }));
    const [url] = mockReplace.mock.calls[0]!;
    const query = new URLSearchParams((url as string).split("?")[1] ?? "");
    expect(query.get("tab")).toBe("cuts");
    expect(query.get("league")).toBe("club");
  });

  it("switching Cuts -> Times keeps a Cuts setId filter", () => {
    renderShell("tab=cuts&setId=abc");
    fireEvent.click(screen.getByRole("tab", { name: "Times" }));
    const [url] = mockReplace.mock.calls[0]!;
    const query = new URLSearchParams((url as string).split("?")[1] ?? "");
    expect(query.get("tab")).toBe("times");
    expect(query.get("setId")).toBe("abc");
  });

  it("switching to the default (Meets) tab keeps unrelated filters", () => {
    renderShell("tab=cuts&setId=abc&course=lcm");
    fireEvent.click(screen.getByRole("tab", { name: "Meets" }));
    const [url] = mockReplace.mock.calls[0]!;
    const query = new URLSearchParams((url as string).split("?")[1] ?? "");
    // `tab` is dropped for the default; sister-tab filters survive.
    expect(query.get("tab")).toBeNull();
    expect(query.get("setId")).toBe("abc");
    expect(query.get("course")).toBe("lcm");
  });
});
