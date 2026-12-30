import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { CoachSwimmerDetail } from "@swim-app/shared";

const { push, hideSwimmer } = vi.hoisted(() => ({ push: vi.fn(), hideSwimmer: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../content/CoachSwimmerDetailContent/actions", () => ({ hideSwimmer }));
vi.mock("../content/CoachSwimmerDetailContent/NotLinkedCard", () => ({
  default: () => <div data-testid="not-linked-card" />,
}));
// The panel is an async server component; each tab has its own tests.
vi.mock("../content/CoachSwimmerDetailContent/SwimmerTabPanel", () => ({
  default: (props: { activeTab: string }) => <div data-testid="tab-body">{props.activeTab}</div>,
}));

import CoachSwimmerDetailContent from "../content/CoachSwimmerDetailContent";
import type { SwimmerFamily } from "../content/CoachSwimmerDetailContent/ProfileDetails";
import { parseSwimmerTab, type SwimmerTab } from "../content/CoachSwimmerDetailContent/swimmerTabs";
import { makeCoachSwimmerDetail } from "./fixtures/coachSwimmerDetail";

const SWIMMER_ID = "00000000-0000-0000-aaaa-000000000001";
const HOUSEHOLD_ID = "00000000-0000-0000-0000-000000000ff0";

const FAMILY: SwimmerFamily = {
  householdId: HOUSEHOLD_ID,
  householdName: "Smith family",
  ownerFullName: "Jane Smith",
  summary: { balanceCents: 12_345, activeSwimmerCount: 2 },
};

interface PageOptions {
  swimmer?: Partial<CoachSwimmerDetail>;
  family?: SwimmerFamily | null;
  activeTab?: SwimmerTab;
  showAddedConfirmation?: boolean;
}

function renderPage({
  swimmer = {},
  family = FAMILY,
  activeTab = "overview",
  showAddedConfirmation = false,
}: PageOptions = {}) {
  return render(
    <CoachSwimmerDetailContent
      swimmer={makeCoachSwimmerDetail({ id: SWIMMER_ID, householdId: HOUSEHOLD_ID, ...swimmer })}
      family={family}
      initialClaimLink={null}
      activeTab={activeTab}
      startAdding={false}
      showAddedConfirmation={showAddedConfirmation}
      accessToken="token"
    />,
  );
}

function openDetails(): HTMLElement {
  fireEvent.click(screen.getByRole("button", { name: "Profile details" }));
  return screen.getByTestId("profile-details");
}

beforeEach(() => {
  push.mockReset();
  hideSwimmer.mockReset();
  // jsdom has no modal support on <dialog>.
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
});

describe("Coach swimmer page: header", () => {
  it("shows name, age, club and next lesson", () => {
    renderPage({
      swimmer: {
        nextLesson: {
          id: "00000000-0000-0000-0000-00000000aaaa",
          startsAt: "2026-12-31T18:00:00Z",
          status: "approved",
          poolName: null,
        },
        clubs: [
          {
            id: "00000000-0000-0000-0000-0000000000c1",
            swimmerId: SWIMMER_ID,
            clubId: null,
            clubName: null,
            otherClubName: "Lagoon Swim Team",
            createdAt: "2024-01-01T00:00:00Z",
            updatedAt: "2024-01-01T00:00:00Z",
          },
        ],
      },
    });
    const header = screen.getByRole("region", { name: "Swimmer summary" });
    expect(within(header).getByRole("heading", { name: "Alex Smith" })).toBeInTheDocument();
    expect(header).toHaveTextContent("Age 12");
    expect(header).toHaveTextContent("Lagoon Swim Team");
    expect(header).toHaveTextContent("Next lesson Thu, Dec 31");
  });

  it("links to the evaluate and booking flows", () => {
    renderPage();
    expect(screen.getByRole("link", { name: "Evaluate swimmer" })).toHaveAttribute(
      "href",
      `/coach/swimmers/${SWIMMER_ID}/evaluate`,
    );
    expect(screen.getByRole("link", { name: "Book lesson" })).toHaveAttribute(
      "href",
      `/coach/book?household=${HOUSEHOLD_ID}&swimmer=${SWIMMER_ID}`,
    );
  });

  it("hides booking for a swimmer with no family, since they can't be booked", () => {
    renderPage({ swimmer: { householdId: null }, family: null });
    expect(screen.queryByRole("link", { name: "Book lesson" })).toBeNull();
  });

  it("shows the gold card only when there are recent bests", () => {
    const { unmount } = renderPage();
    expect(screen.queryByTestId("coach-swimmer-recent-bests")).toBeNull();
    unmount();
    renderPage({
      swimmer: {
        recentBests: {
          count: 1,
          meetId: "00000000-0000-0000-0000-00000000bbbb",
          meetName: "Winter Classic",
          swumOn: "2026-12-06",
        },
      },
    });
    const card = screen.getByTestId("coach-swimmer-recent-bests");
    expect(card).toHaveTextContent("1 personal best");
    expect(card).toHaveTextContent("Winter Classic · Dec 6");
    expect(card).toHaveAttribute("href", `/coach/swimmers/${SWIMMER_ID}?tab=times`);
  });

  it("opens the more menu, moves focus in, and closes on Escape", () => {
    renderPage();
    const trigger = screen.getByRole("button", { name: "More actions" });
    fireEvent.click(trigger);
    const menu = screen.getByRole("menu");
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "Add a meet time",
      "Write a note",
      "Open family",
    ]);
    expect(items[0]).toHaveFocus();
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(items[1]).toHaveFocus();
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("confirms a swimmer that was just added", () => {
    renderPage({ showAddedConfirmation: true });
    expect(screen.getByTestId("coach-swimmer-added-banner")).toHaveTextContent("Alex Smith added.");
  });
});

describe("Coach swimmer page: tabs", () => {
  it("has six linkable tabs with the open one selected", () => {
    renderPage({ activeTab: "notes" });
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "Overview",
      "Skills",
      "Times",
      "Evaluations",
      "Notes",
      "Achievements",
    ]);
    expect(screen.getByRole("tab", { name: "Notes" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute(
      "href",
      `/coach/swimmers/${SWIMMER_ID}`,
    );
    expect(screen.getByTestId("tab-body")).toHaveTextContent("notes");
  });

  it("puts the tab in the URL on click and on arrow keys", () => {
    renderPage();
    fireEvent.click(screen.getByRole("tab", { name: "Skills" }));
    expect(push).toHaveBeenLastCalledWith(`/coach/swimmers/${SWIMMER_ID}?tab=skills`, {
      scroll: false,
    });
    fireEvent.keyDown(screen.getByRole("tab", { name: "Overview" }), { key: "ArrowLeft" });
    expect(push).toHaveBeenLastCalledWith(`/coach/swimmers/${SWIMMER_ID}?tab=achievements`, {
      scroll: false,
    });
  });

  it("falls back to Overview for a missing or unknown tab", () => {
    expect(parseSwimmerTab(undefined)).toBe("overview");
    expect(parseSwimmerTab("starts")).toBe("overview");
    expect(parseSwimmerTab(["times", "notes"])).toBe("times");
  });
});

describe("Coach swimmer page: profile details", () => {
  it("shows the family, balance and contact numbers", () => {
    renderPage({ swimmer: { members: [{ fullName: "Jane Smith", phone: "555-1234" }] } });
    const details = openDetails();
    const card = within(details).getByTestId("coach-swimmer-family-balance");
    expect(card).toHaveTextContent("Smith family");
    expect(card).toHaveTextContent("Jane Smith · 2 swimmers");
    expect(card).toHaveTextContent("$123.45");
    expect(within(card).getByRole("link", { name: "Open family" })).toHaveAttribute(
      "href",
      `/coach/families/${HOUSEHOLD_ID}`,
    );
    expect(within(details).getByRole("link", { name: "555-1234" })).toHaveAttribute(
      "href",
      "tel:555-1234",
    );
  });

  it("marks a balance as low only under $60", () => {
    const withBalance = (balanceCents: number) => ({
      ...FAMILY,
      summary: { balanceCents, activeSwimmerCount: 2 },
    });
    const { unmount } = renderPage({ family: withBalance(5_999) });
    expect(within(openDetails()).getByText("Low")).toBeInTheDocument();
    unmount();
    renderPage({ family: withBalance(6_000) });
    expect(within(openDetails()).queryByText("Low")).toBeNull();
  });

  it("says so when the balance couldn't load", () => {
    renderPage({ family: { ...FAMILY, summary: null } });
    const card = within(openDetails()).getByTestId("coach-swimmer-family-balance");
    expect(card).toHaveTextContent("Couldn't load");
    expect(within(card).queryByText("Low")).toBeNull();
  });

  it("shows when lessons started and how many there have been", () => {
    renderPage({
      swimmer: { lessonStats: { completedCount: 14, firstLessonAt: "2026-10-05T17:00:00Z" } },
    });
    const details = openDetails();
    expect(details).toHaveTextContent("Swimming with you sinceOct 2026");
    expect(details).toHaveTextContent("14 so far");
  });

  it("offers merge only for swimmers with no family", () => {
    const { unmount } = renderPage();
    expect(within(openDetails()).queryByText("Merge with another swimmer")).toBeNull();
    unmount();
    renderPage({ swimmer: { householdId: null }, family: null });
    expect(
      within(openDetails()).getByRole("link", { name: "Merge with another swimmer" }),
    ).toHaveAttribute("href", `/coach/swimmers/${SWIMMER_ID}/merge`);
  });

  it("locks the visibility switch once the swimmer is hidden", () => {
    renderPage({ swimmer: { isPublic: false } });
    const toggle = within(openDetails()).getByRole("switch", { name: /Hide from public/ });
    expect(toggle).toBeChecked();
    expect(toggle).toBeDisabled();
    expect(screen.getByText("Only the family can turn this back on.")).toBeInTheDocument();
  });

  it("asks before hiding, then hides", async () => {
    hideSwimmer.mockResolvedValue({ status: "idle" });
    renderPage({ swimmer: { isPublic: true } });
    fireEvent.click(within(openDetails()).getByRole("switch", { name: /Hide from public/ }));
    expect(hideSwimmer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    await waitFor(() => expect(hideSwimmer).toHaveBeenCalledWith(SWIMMER_ID));
  });

  it("keeps the dialog open with a message when hiding fails", async () => {
    hideSwimmer.mockResolvedValue({ status: "error", message: "Something went wrong." });
    renderPage({ swimmer: { isPublic: true } });
    fireEvent.click(within(openDetails()).getByRole("switch", { name: /Hide from public/ }));
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong.");
  });
});
