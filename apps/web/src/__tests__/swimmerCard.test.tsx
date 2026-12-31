import { vi, describe, it, expect, beforeEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";

import type { RemoveSwimmerState } from "../content/ParentDashboardContent/actions";

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
}));

// jsdom doesn't implement HTMLDialogElement methods
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
  vi.clearAllMocks();
});

import SwimmerCard from "../content/ParentDashboardContent/SwimmerCard";

const mockRemoveAction = vi.fn() as unknown as (
  _prevState: RemoveSwimmerState,
  _formData: FormData,
) => Promise<RemoveSwimmerState>;

const baseProps = {
  id: "swimmer-abc",
  firstName: "Morgan",
  lastName: "Lee",
  age: 10,
  clubName: null,
  isNewSwimmer: false,
  hasUpcomingLesson: false,
  lastEvaluatedLabel: null,
  bestEvent: null,
  onLeaderboards: false,
  colorIndex: 0,
  canBook: true,
  canRemove: true,
  removeAction: mockRemoveAction,
};

describe("SwimmerCard", () => {
  it("renders swimmer name and the Age subheader", () => {
    render(<SwimmerCard {...baseProps} />);
    expect(screen.getByText("Morgan Lee")).toBeInTheDocument();
    expect(screen.getByText("Age 10")).toBeInTheDocument();
  });

  it("appends the club name to the subheader when provided", () => {
    render(<SwimmerCard {...baseProps} clubName="Dragon Swim Club" />);
    expect(screen.getByText("Age 10 \u00B7 Dragon Swim Club")).toBeInTheDocument();
  });

  it("renders the New swimmer body when isNewSwimmer is true", () => {
    render(<SwimmerCard {...baseProps} isNewSwimmer={true} />);
    expect(screen.getByText(/No skills rated yet/i)).toBeInTheDocument();
    expect(screen.getByText(/New swimmer/i)).toBeInTheDocument();
  });

  it("shows Book first lesson button for a new swimmer with no upcoming lesson", () => {
    render(
      <SwimmerCard {...baseProps} isNewSwimmer={true} hasUpcomingLesson={false} />,
    );
    expect(screen.getByRole("link", { name: /book first lesson/i })).toBeInTheDocument();
  });

  it("hides Book first lesson button when the new swimmer already has a lesson booked", () => {
    render(
      <SwimmerCard {...baseProps} isNewSwimmer={true} hasUpcomingLesson={true} />,
    );
    expect(screen.queryByRole("link", { name: /book first lesson/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view progress/i })).toBeInTheDocument();
  });

  it("renders the last-evaluated line when provided", () => {
    render(<SwimmerCard {...baseProps} lastEvaluatedLabel="2 weeks ago" />);
    expect(screen.getByText(/Last evaluated 2 weeks ago/i)).toBeInTheDocument();
  });

  it("hides the last-evaluated line when there is none", () => {
    render(<SwimmerCard {...baseProps} />);
    expect(screen.queryByText(/Last evaluated/i)).not.toBeInTheDocument();
  });

  it("shows the On leaderboards pill when onLeaderboards is true", () => {
    render(<SwimmerCard {...baseProps} onLeaderboards={true} />);
    expect(screen.getByText("On leaderboards")).toBeInTheDocument();
  });

  it("hides the On leaderboards pill when onLeaderboards is false", () => {
    render(<SwimmerCard {...baseProps} onLeaderboards={false} />);
    expect(screen.queryByText("On leaderboards")).not.toBeInTheDocument();
  });

  it("renders the best-event line when bestEvent is provided", () => {
    render(
      <SwimmerCard
        {...baseProps}
        bestEvent={{ label: "50 Free", timeString: "32.15" }}
      />,
    );
    expect(screen.getByText("Best 50 Free")).toBeInTheDocument();
    expect(screen.getByText("32.15")).toBeInTheDocument();
  });

  it("hides the best-event line when bestEvent is null", () => {
    render(<SwimmerCard {...baseProps} />);
    expect(screen.queryByText(/^Best /)).not.toBeInTheDocument();
  });

  it("does not render the removed Profile row or Share stats button", () => {
    render(<SwimmerCard {...baseProps} />);
    expect(screen.queryByText(/^Public$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Private$/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /share stats/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/coming soon/i)).not.toBeInTheDocument();
  });

  it("View progress link points to the swimmer page", () => {
    render(<SwimmerCard {...baseProps} />);
    const link = screen.getByRole("link", { name: /view progress/i });
    expect(link).toHaveAttribute("href", "/dashboard/swimmers/swimmer-abc");
  });

  it("does not render a separate View profile button", () => {
    render(<SwimmerCard {...baseProps} />);
    expect(screen.queryByRole("link", { name: /view profile/i })).not.toBeInTheDocument();
  });

  it("overflow menu is hidden initially", () => {
    render(<SwimmerCard {...baseProps} />);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("overflow menu opens on trigger click", () => {
    render(<SwimmerCard {...baseProps} />);
    fireEvent.click(screen.getByRole("button", { name: /more options for morgan/i }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /remove morgan/i })).toBeInTheDocument();
  });

  it("overflow menu closes on Escape", () => {
    render(<SwimmerCard {...baseProps} />);
    fireEvent.click(screen.getByRole("button", { name: /more options for morgan/i }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("overflow trigger sets aria-expanded correctly", () => {
    render(<SwimmerCard {...baseProps} />);
    const trigger = screen.getByRole("button", { name: /more options for morgan/i });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
  });

  it("clicking Remove calls showModal and closes overflow", () => {
    render(<SwimmerCard {...baseProps} />);
    fireEvent.click(screen.getByRole("button", { name: /more options for morgan/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: /remove morgan/i }));

    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("overflow menu closes on Escape while focus is still on the trigger", () => {
    render(<SwimmerCard {...baseProps} />);
    const trigger = screen.getByRole("button", { name: /more options for morgan/i });
    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("hides the options menu from anyone who can't remove a swimmer", () => {
    render(<SwimmerCard {...baseProps} canRemove={false} />);
    expect(screen.queryByRole("button", { name: /more options/i })).not.toBeInTheDocument();
  });

  it("offers View progress instead of Book first lesson to viewers", () => {
    render(<SwimmerCard {...baseProps} isNewSwimmer={true} canBook={false} />);
    expect(screen.queryByRole("link", { name: /book first lesson/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view progress/i })).toBeInTheDocument();
  });

  it("Book first lesson carries the swimmer to the booking page", () => {
    render(<SwimmerCard {...baseProps} isNewSwimmer={true} />);
    expect(screen.getByRole("link", { name: /book first lesson/i })).toHaveAttribute(
      "href",
      "/dashboard/book?swimmer=swimmer-abc",
    );
  });

  it("the remove dialog says records are kept and is named by its title", () => {
    render(<SwimmerCard {...baseProps} />);
    expect(screen.getByRole("dialog", { hidden: true })).toHaveAttribute(
      "aria-labelledby",
      screen.getByText("Remove Morgan?").id,
    );
    expect(
      screen.getByText("This removes Morgan from your account. Past lesson records are kept."),
    ).toBeInTheDocument();
  });

  it("links to the lessons when removal is blocked", async () => {
    const blocked = vi.fn().mockResolvedValue({
      status: "has_upcoming_lessons",
      upcomingLessonCount: 2,
    });
    render(<SwimmerCard {...baseProps} removeAction={blocked} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove", hidden: true }));
    });
    expect(
      screen.getByText(
        "Morgan still has 2 upcoming lessons. Cancel them before removing Morgan.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "See upcoming lessons", hidden: true }),
    ).toHaveAttribute("href", "/dashboard/lessons");
  });

  it("does not render any parent or guardian name on the card", () => {
    render(<SwimmerCard {...baseProps} />);
    expect(screen.getByText("Morgan Lee")).toBeInTheDocument();
    expect(screen.queryByText(/parent/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/guardian/i)).not.toBeInTheDocument();
  });

  it("persistent remove form is always in the DOM", () => {
    render(<SwimmerCard {...baseProps} />);
    expect(document.getElementById("remove-swimmer-swimmer-abc")).toBeInTheDocument();
  });

  it("confirm button always references the remove form", () => {
    render(<SwimmerCard {...baseProps} />);
    const confirmButton = screen.getByRole("button", { name: "Remove", hidden: true });
    expect(confirmButton).toHaveAttribute("type", "submit");
    expect(confirmButton).toHaveAttribute("form", "remove-swimmer-swimmer-abc");
  });
});
