// Picker-level tests for the parent booking row's resolver integration:
// a closed pool renders disabled with a "Closed" note and never fires the
// onLocationChange callback. The DEFAULT badge follows whichever pool
// won the resolver for the currently viewed date.

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

import CalendarConfigRow from "@/content/BookCalendarContent/CalendarConfigRow";

const egret = { id: "egret", name: "Egret Park", isHomePool: false };
const swallows = { id: "swallows", name: "Swallows Park", isHomePool: false };
const commons = { id: "commons", name: "The Commons", isHomePool: false };

const swimmers = [{ id: "s1", firstName: "Ada", lastName: "L" }];

describe("CalendarConfigRow — closed + default behavior", () => {
  it("shows the DEFAULT badge next to the resolver's winner for the date", () => {
    render(
      <CalendarConfigRow
        locations={[egret, swallows, commons]}
        swimmers={swimmers}
        locationId="swallows"
        defaultLocationId="swallows"
        closedLocationIds={new Set(["egret"])}
        durationMinutes={30}
        swimmerIds={["s1"]}
        swimmerErrorNonce={0}
        isLoading={false}
        onLocationChange={vi.fn()}
        onDurationChange={vi.fn()}
        onSwimmersChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("pool-row-change"));
    const listbox = screen.getByTestId("pool-picker-dialog");
    const swallowsRow = within(listbox).getByText("Swallows Park").closest("li");
    expect(swallowsRow).not.toBeNull();
    expect(within(swallowsRow!).getByText("Default")).toBeTruthy();
  });

  it("disables a pool that is closed on the selected date and skips onLocationChange", () => {
    const onLocationChange = vi.fn();
    render(
      <CalendarConfigRow
        locations={[egret, swallows, commons]}
        swimmers={swimmers}
        locationId="swallows"
        defaultLocationId="swallows"
        // Egret is yearly-closed in January in the Axiom seed. Simulate
        // the parent view sitting on a Jan date by passing egret's id
        // in the closed set.
        closedLocationIds={new Set(["egret"])}
        durationMinutes={30}
        swimmerIds={["s1"]}
        swimmerErrorNonce={0}
        isLoading={false}
        onLocationChange={onLocationChange}
        onDurationChange={vi.fn()}
        onSwimmersChange={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId("pool-row-change"));
    const listbox = screen.getByTestId("pool-picker-dialog");
    const egretRow = within(listbox).getByText("Egret Park").closest("li");
    expect(egretRow).not.toBeNull();
    // Closed badge renders and the row reports aria-disabled.
    expect(within(egretRow!).getByText("Closed")).toBeTruthy();
    expect(egretRow!.getAttribute("aria-disabled")).toBe("true");
    // Clicking the disabled row must not promote the pick — the parent
    // can't accidentally select a pool the slot engine would reject.
    fireEvent.click(egretRow!);
    expect(onLocationChange).not.toHaveBeenCalled();
  });
});
