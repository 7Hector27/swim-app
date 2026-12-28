// Shared navy hero for the Edit + Add swimmer pages. The tests pin
// the layout contract (back link points where the caller asks,
// heading + subtitle render as given, caller-provided tile node is
// rendered as-is) and the wave divider lands below the navy section
// so there's never a white strip in between.

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

import SwimmerFormHero from "../components/SwimmerFormHero";

describe("SwimmerFormHero", () => {
  it("renders the back link with the caller's href and label", () => {
    render(
      <SwimmerFormHero
        backHref="/dashboard"
        backLabel="Dashboard"
        title="Add a swimmer"
        subtitle="Takes about a minute."
        tile={<div data-testid="tile" />}
      />,
    );
    const link = screen.getByRole("link", { name: /Dashboard/ });
    expect(link).toHaveAttribute("href", "/dashboard");
  });

  it("renders the title as an <h1> and the subtitle below it", () => {
    render(
      <SwimmerFormHero
        backHref="/dashboard/swimmers/abc-123"
        backLabel="Lily's progress"
        title="Edit Lily"
        subtitle="Lily Carbajal · Age 5"
        tile={<div data-testid="tile" />}
      />,
    );
    const heading = screen.getByRole("heading", { level: 1, name: "Edit Lily" });
    expect(heading).toBeInTheDocument();
    expect(screen.getByText(/Lily Carbajal · Age 5/)).toBeInTheDocument();
  });

  it("renders the caller-provided tile node as-is", () => {
    render(
      <SwimmerFormHero
        backHref="/dashboard"
        backLabel="Dashboard"
        title="Add a swimmer"
        subtitle="Takes about a minute."
        tile={<div data-testid="tile">LI</div>}
      />,
    );
    const tile = screen.getByTestId("tile");
    expect(tile.textContent).toBe("LI");
  });

  it("places the wave divider immediately after the navy section (no stray strip)", () => {
    const { container } = render(
      <SwimmerFormHero
        backHref="/dashboard"
        backLabel="Dashboard"
        title="Add a swimmer"
        subtitle="Takes about a minute."
        tile={<div data-testid="tile" />}
      />,
    );
    // The hero is a fragment: first child is the <section>, next sibling is
    // the WaveDivider wrapper. Nothing else between them.
    const section = container.querySelector("section");
    expect(section).toBeInTheDocument();
    const nextSibling = section?.nextElementSibling;
    // WaveDivider renders a <div aria-hidden> as its outer element.
    expect(nextSibling?.getAttribute("aria-hidden")).toBe("true");
  });
});
