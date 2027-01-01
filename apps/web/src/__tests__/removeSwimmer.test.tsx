import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const removeSwimmer = vi.hoisted(() => vi.fn());
vi.mock("../content/ParentDashboardContent/actions", () => ({ removeSwimmer }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

import RemovableSwimmerList from "../content/ParentDashboardContent/RemovableSwimmerList";
import SwimmerCard from "../content/ParentDashboardContent/SwimmerCard";

// jsdom has no showModal or close.
beforeEach(() => {
  removeSwimmer.mockReset();
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
});

function Swimmers({ names }: { names: string[] }) {
  return (
    <RemovableSwimmerList>
      {names.map((name) => (
        <SwimmerCard
          key={name}
          id={name.toLowerCase()}
          firstName={name}
          lastName="Lee"
          age={10}
          clubName={null}
          isNewSwimmer={false}
          hasUpcomingLesson={false}
          lastEvaluatedLabel={null}
          bestEvent={null}
          onLeaderboards={false}
          colorIndex={0}
          canBook
          canRemove
        />
      ))}
    </RemovableSwimmerList>
  );
}

function openPopUpFor(name: string) {
  fireEvent.click(screen.getByRole("button", { name: `More options for ${name}` }));
  fireEvent.click(screen.getByRole("menuitem", { name: `Remove ${name}` }));
}

async function pressRemove() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  });
}

describe("removing a swimmer", () => {
  it("asks first, in a pop-up named by its title", () => {
    render(<Swimmers names={["Diego"]} />);
    openPopUpFor("Diego");
    expect(screen.getByRole("dialog", { name: "Remove Diego?" })).toHaveAttribute("open");
    expect(
      screen.getByText("This removes Diego from your account. Past lesson records are kept."),
    ).toBeInTheDocument();
  });

  it("keeps the pop-up open to say it's done, after the card is gone", async () => {
    removeSwimmer.mockResolvedValue({ status: "removed" });
    const { rerender } = render(<Swimmers names={["Diego", "Lucia"]} />);
    openPopUpFor("Diego");
    await pressRemove();
    rerender(<Swimmers names={["Lucia"]} />);

    expect(removeSwimmer.mock.calls[0]?.[0]).toBe("diego");
    expect(screen.getByRole("dialog", { name: "Diego was removed." })).toHaveAttribute("open");
    expect(screen.getByText("Diego was removed.")).toHaveFocus();
    expect(screen.queryByText("Remove Diego?")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Your swimmers" })).toHaveFocus();
  });

  it("puts focus on the list when Escape closes the done state", async () => {
    removeSwimmer.mockResolvedValue({ status: "removed" });
    render(<Swimmers names={["Diego"]} />);
    openPopUpFor("Diego");
    await pressRemove();
    // What the browser does on Escape.
    screen.getByRole<HTMLDialogElement>("dialog").close();
    expect(screen.getByRole("group", { name: "Your swimmers" })).toHaveFocus();
  });

  it("starts fresh for the next swimmer", async () => {
    removeSwimmer.mockResolvedValue({ status: "removed" });
    const { rerender } = render(<Swimmers names={["Diego", "Lucia"]} />);
    openPopUpFor("Diego");
    await pressRemove();
    rerender(<Swimmers names={["Lucia"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    openPopUpFor("Lucia");
    expect(screen.getByRole("dialog", { name: "Remove Lucia?" })).toBeInTheDocument();
  });

  it("goes back to the menu button after Cancel", () => {
    render(<Swimmers names={["Diego"]} />);
    openPopUpFor("Diego");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More options for Diego" })).toHaveFocus();
  });

  it("comes back to say it's done if it was closed during the request", async () => {
    let finish: (state: { status: "removed" }) => void = () => {};
    removeSwimmer.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(<Swimmers names={["Diego"]} />);
    openPopUpFor("Diego");
    await pressRemove();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => finish({ status: "removed" }));
    expect(screen.getByRole("dialog", { name: "Diego was removed." })).toHaveAttribute("open");
    expect(screen.getByText("Diego was removed.")).toHaveFocus();
  });

  it("links to the lessons when removal is blocked", async () => {
    removeSwimmer.mockResolvedValue({ status: "has_upcoming_lessons", upcomingLessonCount: 2 });
    render(<Swimmers names={["Diego"]} />);
    openPopUpFor("Diego");
    await pressRemove();
    expect(
      screen.getByText("Diego still has 2 upcoming lessons. Cancel them before removing Diego."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See upcoming lessons" })).toHaveAttribute(
      "href",
      "/dashboard/lessons",
    );
  });
});
