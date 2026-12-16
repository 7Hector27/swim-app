// Tests for the "no swimmers" branch of BookGate.
//
// The low-funds branch is already covered by bookInsufficientBalance.test.tsx
// and the related bookAddFundsLink / balance tests. This file pins the
// no-swimmers path only:
//
//   1. A BookLink click with swimmerCount === 0 preventDefaults the
//      navigation and opens the "Add your swimmer first" modal.
//   2. Landing on /dashboard/book directly with no swimmers auto-opens
//      the same modal via BookPageAutoGate (belt-and-suspenders defense
//      against the typed-URL case).
//   3. When the swimmer modal is active, the low-funds modal does not
//      double-render — add-a-swimmer wins when both conditions hold.
//
// Tests use real BookGateProvider so the gate logic runs end-to-end.

import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

import { BookGateProvider, BookLink } from "../components/BookGate/BookGate";
import BookPageAutoGate from "../components/BookGate/BookPageAutoGate";

describe("BookGate — no-swimmers modal", () => {
  it("opens the 'Add your swimmer first' modal and preventDefaults the click when a BookLink fires with swimmerCount=0", () => {
    render(
      <BookGateProvider swimmerCount={0} balanceCents={100_000} isViewer={false}>
        <BookLink>Book a lesson</BookLink>
      </BookGateProvider>,
    );

    const link = screen.getByRole("link", { name: "Book a lesson" });
    // React synthetic event: fireEvent.click lets React run its handler,
    // which flips state and renders the modal. Checking defaultPrevented
    // on the native event proves the Link's href navigation won't fire.
    const prevented = !fireEvent.click(link);

    expect(prevented).toBe(true);
    expect(screen.getByText("Add your swimmer first")).toBeInTheDocument();
    expect(screen.getByTestId("book-gate-add-swimmer")).toBeInTheDocument();
  });

  it("does NOT open the modal (or preventDefault) when the user has at least one swimmer", () => {
    render(
      <BookGateProvider swimmerCount={1} balanceCents={100_000} isViewer={false}>
        <BookLink>Book a lesson</BookLink>
      </BookGateProvider>,
    );

    const link = screen.getByRole("link", { name: "Book a lesson" });
    const prevented = !fireEvent.click(link);

    // No modal and the click runs to completion — the gate doesn't
    // intercept when the parent has a swimmer and the balance is healthy.
    expect(prevented).toBe(false);
    expect(screen.queryByText("Add your swimmer first")).not.toBeInTheDocument();
  });

  it("auto-opens the no-swimmers modal on /dashboard/book direct load (BookPageAutoGate)", async () => {
    await act(async () => {
      render(
        <BookGateProvider swimmerCount={0} balanceCents={100_000} isViewer={false}>
          <BookPageAutoGate />
        </BookGateProvider>,
      );
    });

    // Mount-time hook fires with no click — the modal is visible as
    // soon as the page renders.
    expect(screen.getByText("Add your swimmer first")).toBeInTheDocument();
    expect(screen.getByTestId("book-gate-add-swimmer")).toBeInTheDocument();
  });

  it("stays silent on /dashboard/book for a viewer-role member, even with zero swimmers", async () => {
    // Viewers can't book anyway — bookGate.evaluate() returns null, so
    // BookPageAutoGate must not interrupt them with a modal they can't
    // act on (the Add-a-swimmer screen is owner/manager-only).
    await act(async () => {
      render(
        <BookGateProvider swimmerCount={0} balanceCents={0} isViewer={true}>
          <BookPageAutoGate />
        </BookGateProvider>,
      );
    });

    expect(screen.queryByText("Add your swimmer first")).not.toBeInTheDocument();
  });

  it("opens the no-swimmers modal (not the low-funds one) when both conditions hold", () => {
    // A brand-new parent has no swimmers AND no funds. Topping up
    // credit doesn't unblock booking if nobody's on the lesson, so the
    // swimmer prompt wins. Prove the gate picks "no_swimmers" over
    // "low_funds" when the click fires.
    render(
      <BookGateProvider swimmerCount={0} balanceCents={0} isViewer={false}>
        <BookLink>Book a lesson</BookLink>
      </BookGateProvider>,
    );

    fireEvent.click(screen.getByRole("link", { name: "Book a lesson" }));

    expect(screen.getByText("Add your swimmer first")).toBeInTheDocument();
    expect(screen.queryByText("Add funds before booking")).not.toBeInTheDocument();
  });
});
