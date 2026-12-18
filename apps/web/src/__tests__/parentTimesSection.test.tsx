import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

import ParentTimesSection from "@/content/ParentSwimmerProgressContent/sections/ParentTimesSection";
import { emptyTimesViewFixture, timesViewFixture } from "./timesViewFixture";

describe("ParentTimesSection", () => {
  it("renders meet names as plain text (no coach-meet links) and shows no Add swim or edit controls", () => {
    render(<ParentTimesSection view={timesViewFixture} />);

    // The meet name appears both in the Best line of the card header
    // and in the meet-history list. Neither should be wrapped in an
    // <a>: parents can't open /coach/meets/:id.
    const matches = screen.getAllByText("Winter Invite");
    expect(matches.length).toBeGreaterThan(0);
    for (const match of matches) {
      expect(match.closest("a")).toBeNull();
    }

    // No "Add swim" / "Add meet time" button anywhere.
    expect(screen.queryByRole("button", { name: /add (meet )?time/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /add swim/i })).toBeNull();

    // No edit affordance (edit / delete on a swim row). The parent
    // section is read-only.
    expect(screen.queryByRole("button", { name: /^edit/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^delete/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /^edit/i })).toBeNull();
  });

  it("renders the per-set level badge, next-cut gap, and a 50 Free best-time header", () => {
    render(<ParentTimesSection view={timesViewFixture} />);

    // Best-time header for 50 Free shows the pre-formatted PB. It
    // also appears in the history row below, so we accept ≥ 1 match.
    expect(screen.getAllByText("34.12").length).toBeGreaterThan(0);
    // Levels chip: reached level sits in a badge, qualifying-set
    // branches don't fire here (fixture is a levels set). The next-cut
    // label also appears in the focus-events list, so both matches are
    // acceptable here.
    expect(screen.getAllByText(/^B$/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/0\.12 s to BB/i).length).toBeGreaterThan(0);
  });

  it("renders an empty-state message when the swimmer has no courses", () => {
    render(<ParentTimesSection view={emptyTimesViewFixture} />);
    expect(screen.getByText(/no meet times yet\./i)).toBeInTheDocument();
  });
});
