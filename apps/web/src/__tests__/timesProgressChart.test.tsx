import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

import TimesProgressChart from "@/content/SwimmerProgressContent/charts/TimesProgressChart";
import {
  emptyTimesViewFixture,
  fiftyBackDqOnlyCard,
  timesViewFixture,
} from "./timesViewFixture";

describe("TimesProgressChart", () => {
  it("renders cut lines with level + time labels and one SVG circle per non-DQ history point", () => {
    const { container } = render(
      <TimesProgressChart view={timesViewFixture} swimmerFirstName="Lily" />,
    );

    // Each level's label is pre-formatted by the server; the chart just
    // renders it verbatim on the right edge of the plot. "B 36.00" and
    // "BB 34.00" land as dashed-line labels; "A 32.00" is the one
    // above the next cut.
    expect(screen.getByText("B 36.00")).toBeInTheDocument();
    expect(screen.getByText("BB 34.00")).toBeInTheDocument();
    expect(screen.getByText("A 32.00")).toBeInTheDocument();

    // Dashed cut lines render as <line> with strokeDasharray. Matches
    // the three chartCutLines from the fixture.
    const dashedLines = container.querySelectorAll("line[stroke-dasharray]");
    expect(dashedLines.length).toBe(3);

    // Chart point dots: one <circle> per non-DQ swim (3), each with a
    // 16-radius transparent hit target — so 6 circles total per point
    // layer. The DQ-only 50 Back event is behind a different picker
    // option, so it never contributes to this count.
    const circles = container.querySelectorAll("circle");
    expect(circles.length).toBe(6);
  });

  it("excludes events with only DQ swims from the picker", () => {
    render(<TimesProgressChart view={timesViewFixture} swimmerFirstName="Lily" />);

    // Fixture has two SCY events: 50 Free (plottable) and 50 Back
    // (DQ-only). Only 50 Free should appear in the picker. The
    // tablet+ pill variant renders as a role=tab; the phone <select>
    // renders options with the same label text, so we check both
    // surfaces and accept one or the other.
    const freePillOrOption = screen
      .queryAllByRole("tab", { name: /^50 free$/i })
      .concat(screen.queryAllByRole("option", { name: /^50 free$/i }));
    expect(freePillOrOption.length).toBeGreaterThan(0);

    expect(screen.queryByRole("tab", { name: /^50 back$/i })).toBeNull();
    expect(screen.queryByRole("option", { name: /^50 back$/i })).toBeNull();
  });

  it("falls back to an empty-state message when the swimmer has no courses", () => {
    render(
      <TimesProgressChart view={emptyTimesViewFixture} swimmerFirstName="Lily" />,
    );
    expect(screen.getByText(/No meet times yet to chart for Lily\./i)).toBeInTheDocument();
  });

  it("renders without crashing when the active course has only DQ events", () => {
    // Craft a fixture where the only event in the active course is
    // DQ-only. The course toggle still shows SCY, but the picker
    // reports "No meet times yet in this course" instead of crashing
    // on an empty point list.
    const view = {
      ...timesViewFixture,
      courses: [
        {
          ...timesViewFixture.courses[0]!,
          events: [fiftyBackDqOnlyCard],
          swimCount: 1,
        },
      ],
    };
    render(<TimesProgressChart view={view} swimmerFirstName="Lily" />);
    expect(
      screen.getByText(/No meet times yet in this course for Lily\./i),
    ).toBeInTheDocument();
  });
});
