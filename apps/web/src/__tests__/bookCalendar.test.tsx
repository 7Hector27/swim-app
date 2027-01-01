import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, act, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("../content/BookCalendarContent/actions", () => ({
  fetchRangeAction: vi.fn().mockResolvedValue(null),
  findFirstAvailableDayAction: vi.fn().mockResolvedValue(null),
  createBookingAction: vi.fn(),
}));

import * as actions from "../content/BookCalendarContent/actions";

import {
  getMondayOfWeek,
  formatWeekLabel,
  isHourMark,
  buildGridRows,
  isInSelectionSpan,
  firstAvailableDayInWeek,
} from "../content/BookCalendarContent/helpers";
import type { WeekDayAvailability } from "@swim-app/shared";

// ---------------------------------------------------------------------------
// helpers.ts
// ---------------------------------------------------------------------------

describe("getMondayOfWeek", () => {
  it("Wednesday returns the Monday of that week", () => {
    expect(getMondayOfWeek("2026-10-14")).toBe("2026-10-12");
  });

  it("Monday returns itself", () => {
    expect(getMondayOfWeek("2026-10-12")).toBe("2026-10-12");
  });

  it("Sunday returns the Monday of the same ISO week", () => {
    expect(getMondayOfWeek("2026-10-18")).toBe("2026-10-12");
  });
});

describe("formatWeekLabel", () => {
  it("formats a week range correctly", () => {
    expect(formatWeekLabel("2026-10-12")).toBe("Oct 12 \u2013 18, 2026");
  });
});

describe("isHourMark", () => {
  it("returns true for xx:00", () => {
    expect(isHourMark("16:00")).toBe(true);
  });

  it("returns false for xx:15", () => {
    expect(isHourMark("16:15")).toBe(false);
  });
});

describe("buildGridRows", () => {
  it("returns empty array when no days", () => {
    expect(buildGridRows([])).toEqual([]);
  });

  it("returns 15-min slots within a teaching window", () => {
    const day: WeekDayAvailability = {
      date: "2026-10-12",
      dayState: "open",
      openCount: 4,
      totalCount: 4,
      teachingWindows: [{ start: "16:00", end: "17:00" }],
      slots: [],
    };
    expect(buildGridRows([day])).toEqual(["16:00", "16:15", "16:30", "16:45"]);
  });
});

describe("isInSelectionSpan", () => {
  it("start of span is included", () => {
    expect(isInSelectionSpan("16:15", "16:15", 30)).toBe(true);
  });

  it("middle of span is included", () => {
    expect(isInSelectionSpan("16:30", "16:15", 30)).toBe(true);
  });

  it("exclusive end is not included", () => {
    expect(isInSelectionSpan("16:45", "16:15", 30)).toBe(false);
  });

  it("before span is not included", () => {
    expect(isInSelectionSpan("16:00", "16:15", 30)).toBe(false);
  });
});

describe("firstAvailableDayInWeek", () => {
  function makeAvailDay(date: string, dayState: WeekDayAvailability["dayState"], openCount: number): WeekDayAvailability {
    return { date, dayState, openCount, totalCount: openCount, teachingWindows: [], slots: [] };
  }

  it("returns today when today is open with available slots", () => {
    const days = [makeAvailDay("2026-10-15", "open", 3)];
    expect(firstAvailableDayInWeek(days, "2026-10-15")).toBe("2026-10-15");
  });

  it("skips today and returns next open day when today is closed", () => {
    const days = [
      makeAvailDay("2026-10-15", "closed", 0),
      makeAvailDay("2026-10-16", "open", 2),
    ];
    expect(firstAvailableDayInWeek(days, "2026-10-15")).toBe("2026-10-16");
  });

  it("skips today and returns next open day when today is fully booked", () => {
    const days = [
      makeAvailDay("2026-10-15", "open", 0),
      makeAvailDay("2026-10-16", "open", 1),
    ];
    expect(firstAvailableDayInWeek(days, "2026-10-15")).toBe("2026-10-16");
  });

  it("returns null when no open days with available slots", () => {
    const days = [
      makeAvailDay("2026-10-15", "closed", 0),
      makeAvailDay("2026-10-16", "closed", 0),
    ];
    expect(firstAvailableDayInWeek(days, "2026-10-15")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// BottomBar
// ---------------------------------------------------------------------------

import BottomBar from "../content/BookCalendarContent/BottomBar";

describe("BottomBar", () => {
  const noop = () => {};

  it("shows 'No time picked yet' and disabled button when no selection", () => {
    render(
      <BottomBar
        selectedStartsAt={null}
        tooSoon={false}
        durationMinutes={30}
        swimmerIds={[]}
        needsApproval={false}
        bookingMinAdvanceHours={16}
        onConfirm={noop}
        isConfirming={false}
      />,
    );
    expect(screen.getByText("No time picked yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /confirm booking/i })).toBeDisabled();
  });

  it("shows too-soon message and disabled button when tooSoon=true", () => {
    render(
      <BottomBar
        selectedStartsAt={null}
        tooSoon={true}
        durationMinutes={30}
        swimmerIds={[]}
        needsApproval={false}
        bookingMinAdvanceHours={16}
        onConfirm={noop}
        isConfirming={false}
      />,
    );
    expect(screen.getByText(/Less than 16 hours away/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /confirm booking/i })).toBeDisabled();
  });

  it("shows a number-free too-soon label when bookingMinAdvanceHours is null", () => {
    // Guard against the old silent-16 fallback: when the response hasn't
    // echoed a window yet, we must not invent "Less than 16 hours away."
    render(
      <BottomBar
        selectedStartsAt={null}
        tooSoon={true}
        durationMinutes={30}
        swimmerIds={[]}
        needsApproval={false}
        bookingMinAdvanceHours={null}
        onConfirm={noop}
        isConfirming={false}
      />,
    );
    expect(screen.queryByText(/16 hours/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Less than/)).not.toBeInTheDocument();
    expect(screen.getByText(/Too close to the lesson/i)).toBeInTheDocument();
  });

  it("shows formatted time and enabled button when selection + no swimmers", () => {
    render(
      <BottomBar
        selectedStartsAt="2026-10-14T23:15:00.000Z"
        tooSoon={false}
        durationMinutes={30}
        swimmerIds={[]}
        needsApproval={false}
        bookingMinAdvanceHours={16}
        onConfirm={noop}
        isConfirming={false}
      />,
    );
    expect(screen.getByRole("button", { name: /confirm booking/i })).not.toBeDisabled();
  });

  it("calls onConfirm when tapping Confirm with no swimmers selected", () => {
    const onConfirm = vi.fn();
    render(
      <BottomBar
        selectedStartsAt="2026-10-14T23:15:00.000Z"
        tooSoon={false}
        durationMinutes={30}
        swimmerIds={[]}
        needsApproval={false}
        bookingMinAdvanceHours={16}
        onConfirm={onConfirm}
        isConfirming={false}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /confirm booking/i }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("shows price and enabled button when selection + swimmers", () => {
    render(
      <BottomBar
        selectedStartsAt="2026-10-14T23:15:00.000Z"
        tooSoon={false}
        durationMinutes={30}
        swimmerIds={["s-1"]}
        needsApproval={false}
        bookingMinAdvanceHours={16}
        totalPriceCents={6_000}
        onConfirm={noop}
        isConfirming={false}
      />,
    );
    expect(screen.getByText("$60.00")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /confirm booking/i })).not.toBeDisabled();
  });

  it("shows day and date in time label when selection present", () => {
    // 2026-10-12T23:00:00.000Z = Mon Oct 12 4:00 PM PDT
    render(
      <BottomBar
        selectedStartsAt="2026-10-12T23:00:00.000Z"
        tooSoon={false}
        durationMinutes={60}
        swimmerIds={["s-1"]}
        needsApproval={false}
        bookingMinAdvanceHours={16}
        onConfirm={noop}
        isConfirming={false}
      />,
    );
    expect(screen.getByText(/Mon/)).toBeInTheDocument();
    expect(screen.getByText(/Oct 12/)).toBeInTheDocument();
  });

  it("shows 'Jason will confirm' when needsApproval=true and selection present", () => {
    render(
      <BottomBar
        selectedStartsAt="2026-10-14T23:15:00.000Z"
        tooSoon={false}
        durationMinutes={30}
        swimmerIds={["s-1"]}
        needsApproval={true}
        bookingMinAdvanceHours={16}
        onConfirm={noop}
        isConfirming={false}
      />,
    );
    expect(screen.getByText(/Jason will confirm/)).toBeInTheDocument();
  });

  it("button is disabled and shows pending label while isConfirming=true", () => {
    render(
      <BottomBar
        selectedStartsAt="2026-10-14T23:15:00.000Z"
        tooSoon={false}
        durationMinutes={30}
        swimmerIds={["s-1"]}
        needsApproval={false}
        bookingMinAdvanceHours={16}
        onConfirm={noop}
        isConfirming={true}
      />,
    );
    const btn = screen.getByRole("button", { name: /booking/i });
    expect(btn).toBeDisabled();
    expect(btn).toHaveTextContent("Booking…");
  });

  it("does not show 'Jason will confirm' when needsApproval=false", () => {
    render(
      <BottomBar
        selectedStartsAt="2026-10-14T23:15:00.000Z"
        tooSoon={false}
        durationMinutes={30}
        swimmerIds={["s-1"]}
        needsApproval={false}
        bookingMinAdvanceHours={16}
        onConfirm={noop}
        isConfirming={false}
      />,
    );
    expect(screen.queryByText(/Jason will confirm/)).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// WeekGrid
// ---------------------------------------------------------------------------

import WeekGrid from "../content/BookCalendarContent/WeekGrid";

function makeDay(
  date: string,
  overrides: Partial<WeekDayAvailability> = {},
): WeekDayAvailability {
  return {
    date,
    dayState: "open",
    openCount: 1,
    totalCount: 1,
    teachingWindows: [{ start: "16:00", end: "16:15" }],
    slots: [
      {
        startsAt: `${date}T23:00:00.000Z`,
        state: "available",
      },
    ],
    ...overrides,
  };
}

const SEVEN_DAYS = [
  "2026-10-12",
  "2026-10-13",
  "2026-10-14",
  "2026-10-15",
  "2026-10-16",
  "2026-10-17",
  "2026-10-18",
].map((date, index) =>
  index === 0 ? makeDay(date) : makeDay(date, { dayState: "closed", openCount: 0, totalCount: 0, teachingWindows: [], slots: [] }),
);

describe("WeekGrid", () => {
  it("renders available slot as a button", () => {
    render(
      <WeekGrid
        days={SEVEN_DAYS}
        durationMinutes={30}
        selectedStartsAt={null}
        todayStr="2026-10-14"
        onSlotClick={() => {}}
      />,
    );
    const buttons = screen.getAllByRole("button");
    expect(buttons.length).toBeGreaterThan(0);
  });

  it("no cell has a title attribute", () => {
    const { container } = render(
      <WeekGrid
        days={SEVEN_DAYS}
        durationMinutes={30}
        selectedStartsAt={null}
        todayStr="2026-10-14"
        onSlotClick={() => {}}
      />,
    );
    const withTitle = container.querySelectorAll("[title]");
    expect(withTitle).toHaveLength(0);
  });

  it("clicking available slot calls onSlotClick", () => {
    const handler = vi.fn();
    render(
      <WeekGrid
        days={SEVEN_DAYS}
        durationMinutes={30}
        selectedStartsAt={null}
        todayStr="2026-10-14"
        onSlotClick={handler}
      />,
    );
    const buttons = screen.getAllByRole("button");
    fireEvent.click(buttons[0]!);
    expect(handler).toHaveBeenCalledOnce();
  });

  it("selected slot has aria-pressed=true", () => {
    const selectedIso = "2026-10-12T23:00:00.000Z";
    render(
      <WeekGrid
        days={SEVEN_DAYS}
        durationMinutes={30}
        selectedStartsAt={selectedIso}
        todayStr="2026-10-14"
        onSlotClick={() => {}}
      />,
    );
    const pressed = screen.getAllByRole("button").filter(
      (btn) => btn.getAttribute("aria-pressed") === "true",
    );
    expect(pressed.length).toBeGreaterThan(0);
  });

  it("picking Monday slot does not highlight the same clock time on other days", () => {
    // Mon and Tue both have a slot at 23:00 UTC (same LA clock time, different dates)
    const monSlot = "2026-10-12T23:00:00.000Z";
    const tueSlot = "2026-10-13T23:00:00.000Z";
    const twoDays = [
      makeDay("2026-10-12", { teachingWindows: [{ start: "16:00", end: "17:00" }], slots: [{ startsAt: monSlot, state: "available" }] }),
      makeDay("2026-10-13", { teachingWindows: [{ start: "16:00", end: "17:00" }], slots: [{ startsAt: tueSlot, state: "available" }] }),
      ...["2026-10-14","2026-10-15","2026-10-16","2026-10-17","2026-10-18"].map((d) =>
        makeDay(d, { dayState: "closed", openCount: 0, totalCount: 0, teachingWindows: [], slots: [] }),
      ),
    ];
    render(
      <WeekGrid
        days={twoDays}
        durationMinutes={60}
        selectedStartsAt={monSlot}
        todayStr="2026-10-14"
        onSlotClick={() => {}}
      />,
    );
    const pressed = screen.getAllByRole("button").filter(
      (btn) => btn.getAttribute("aria-pressed") === "true",
    );
    // Only Monday's slot should be pressed, not Tuesday's
    expect(pressed).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// CalendarConfigRow
// ---------------------------------------------------------------------------

import CalendarConfigRow from "../content/BookCalendarContent/CalendarConfigRow";

const LOCATIONS = [
  { id: "loc-1", name: "Sunset Pool", isHomePool: true },
  { id: "loc-2", name: "Oak Park Pool", isHomePool: false },
];
const SWIMMERS = [
  {
    id: "s-1",
    firstName: "Maya",
    lastName: "Smith",
    birthDate: "2015-03-10",
    sex: "female" as const,
    isPublic: false,
    createdAt: "2024-01-01T00:00:00Z",
    updatedAt: "2024-01-01T00:00:00Z",
    clubs: [],
    currentLeagues: [] as ("club" | "summer_league")[],
  },
  {
    id: "s-2",
    firstName: "Kai",
    lastName: "Smith",
    birthDate: "2017-06-22",
    sex: "male" as const,
    isPublic: false,
    createdAt: "2024-01-01T00:00:00Z",
    updatedAt: "2024-01-01T00:00:00Z",
    clubs: [],
    currentLeagues: [] as ("club" | "summer_league")[],
  },
];

describe("CalendarConfigRow", () => {
  it("lists every pool inside the Change ↦ picker and marks the current one selected", () => {
    const onLocationChange = vi.fn();
    render(
      <CalendarConfigRow
        locations={LOCATIONS}
        swimmers={SWIMMERS}
        locationId="loc-1"
        durationMinutes={30}
        swimmerIds={[]}
        isLoading={false}
        swimmerErrorNonce={0}
        onLocationChange={onLocationChange}
        onDurationChange={() => {}}
        onSwimmersChange={() => {}}
      />,
    );
    // Collapsed row shows only the currently selected pool — matches
    // the one-line summary the new design leads with.
    expect(screen.getByTestId("pool-row-selected").textContent).toMatch(
      /^Sunset Pool$/,
    );
    expect(screen.queryByText("Oak Park Pool")).toBeNull();

    // Open the picker via the "Change" link.
    fireEvent.click(screen.getByTestId("pool-row-change"));

    // Picker is a listbox of role="option" entries; the currently-selected
    // one carries aria-selected="true".
    const listbox = screen.getByTestId("pool-picker-dialog");
    const options = within(listbox).getAllByRole("option");
    expect(options).toHaveLength(2);
    const sunsetOption = within(listbox).getByRole("option", { name: /Sunset Pool/ });
    const oakOption = within(listbox).getByRole("option", { name: /Oak Park Pool/ });
    expect(sunsetOption).toHaveAttribute("aria-selected", "true");
    expect(oakOption).toHaveAttribute("aria-selected", "false");

    // Tapping another pool fires onLocationChange with its id.
    fireEvent.click(oakOption);
    expect(onLocationChange).toHaveBeenCalledWith("loc-2");
  });

  it("hides the Change control when only one pool is available (single-pool household)", () => {
    // Households with a single named pool / home pool have nothing to
    // pick between — the "Change" control is dead weight and would
    // open an empty picker. The row still renders the pool's name,
    // just without an action.
    render(
      <CalendarConfigRow
        locations={[LOCATIONS[0]!]}
        swimmers={SWIMMERS}
        locationId="loc-1"
        durationMinutes={30}
        swimmerIds={[]}
        isLoading={false}
        swimmerErrorNonce={0}
        onLocationChange={() => {}}
        onDurationChange={() => {}}
        onSwimmersChange={() => {}}
      />,
    );

    expect(screen.getByTestId("pool-row-selected").textContent).toMatch(
      /^Sunset Pool$/,
    );
    // No Change button and no picker dialog — the row collapses to a
    // plain label.
    expect(screen.queryByTestId("pool-row-change")).toBeNull();
    expect(screen.queryByTestId("pool-picker-dialog")).toBeNull();
  });

  it("renders all swimmer names", () => {
    render(
      <CalendarConfigRow
        locations={LOCATIONS}
        swimmers={SWIMMERS}
        locationId="loc-1"
        durationMinutes={30}
        swimmerIds={[]}
        isLoading={false}
        swimmerErrorNonce={0}
        onLocationChange={() => {}}
        onDurationChange={() => {}}
        onSwimmersChange={() => {}}
      />,
    );
    expect(screen.getByText("Maya Smith")).toBeInTheDocument();
    expect(screen.getByText("Kai Smith")).toBeInTheDocument();
  });

  it("calls onDurationChange when duration button clicked", () => {
    const handler = vi.fn();
    render(
      <CalendarConfigRow
        locations={LOCATIONS}
        swimmers={SWIMMERS}
        locationId="loc-1"
        durationMinutes={30}
        swimmerIds={[]}
        isLoading={false}
        swimmerErrorNonce={0}
        onLocationChange={() => {}}
        onDurationChange={handler}
        onSwimmersChange={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "45 min" }));
    expect(handler).toHaveBeenCalledWith(45);
  });

  it("duration buttons are disabled when isLoading=true", () => {
    render(
      <CalendarConfigRow
        locations={LOCATIONS}
        swimmers={SWIMMERS}
        locationId="loc-1"
        durationMinutes={30}
        swimmerIds={[]}
        isLoading={true}
        swimmerErrorNonce={0}
        onLocationChange={() => {}}
        onDurationChange={() => {}}
        onSwimmersChange={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: "30 min" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "45 min" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "60 min" })).toBeDisabled();
  });

  it("shows checkmark on selected swimmer and plus on unselected", () => {
    render(
      <CalendarConfigRow
        locations={[]}
        swimmers={SWIMMERS}
        locationId={null}
        durationMinutes={30}
        swimmerIds={[SWIMMERS[0]!.id]}
        isLoading={false}
        swimmerErrorNonce={0}
        onLocationChange={() => {}}
        onDurationChange={() => {}}
        onSwimmersChange={() => {}}
      />,
    );
    const mayaBtn = screen.getByRole("button", { name: "Maya Smith" });
    const kaiBtn = screen.getByRole("button", { name: "Kai Smith" });
    expect(mayaBtn).toHaveAttribute("aria-pressed", "true");
    expect(kaiBtn).toHaveAttribute("aria-pressed", "false");
  });

  it("shows 'Family lesson · N' when 2+ swimmers selected", () => {
    render(
      <CalendarConfigRow
        locations={[]}
        swimmers={SWIMMERS}
        locationId={null}
        durationMinutes={30}
        swimmerIds={[SWIMMERS[0]!.id, SWIMMERS[1]!.id]}
        isLoading={false}
        swimmerErrorNonce={0}
        onLocationChange={() => {}}
        onDurationChange={() => {}}
        onSwimmersChange={() => {}}
      />,
    );
    expect(screen.getByText("Family lesson · 2")).toBeInTheDocument();
  });

  it("shows swimmer error when swimmerErrorNonce has fired and none selected", () => {
    render(
      <CalendarConfigRow
        locations={[]}
        swimmers={SWIMMERS}
        locationId={null}
        durationMinutes={30}
        swimmerIds={[]}
        isLoading={false}
        swimmerErrorNonce={1}
        onLocationChange={() => {}}
        onDurationChange={() => {}}
        onSwimmersChange={() => {}}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/Pick who.s swimming/);
  });

  it("does not show swimmer error when swimmerErrorNonce has fired but a swimmer is selected", () => {
    render(
      <CalendarConfigRow
        locations={[]}
        swimmers={SWIMMERS}
        locationId={null}
        durationMinutes={30}
        swimmerIds={[SWIMMERS[0]!.id]}
        isLoading={false}
        swimmerErrorNonce={1}
        onLocationChange={() => {}}
        onDurationChange={() => {}}
        onSwimmersChange={() => {}}
      />,
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows instruction text when multiple swimmers available", () => {
    render(
      <CalendarConfigRow
        locations={[]}
        swimmers={SWIMMERS}
        locationId={null}
        durationMinutes={30}
        swimmerIds={[]}
        isLoading={false}
        swimmerErrorNonce={0}
        onLocationChange={() => {}}
        onDurationChange={() => {}}
        onSwimmersChange={() => {}}
      />,
    );
    expect(screen.getByText(/Tap everyone who.s swimming/)).toBeInTheDocument();
  });

  it("does not show instruction text when only one swimmer", () => {
    render(
      <CalendarConfigRow
        locations={[]}
        swimmers={[SWIMMERS[0]!]}
        locationId={null}
        durationMinutes={30}
        swimmerIds={[]}
        isLoading={false}
        swimmerErrorNonce={0}
        onLocationChange={() => {}}
        onDurationChange={() => {}}
        onSwimmersChange={() => {}}
      />,
    );
    expect(screen.queryByText(/Tap everyone who.s swimming/)).not.toBeInTheDocument();
  });

  it("shows the Add your home pool nudge under the Pool row when hasHomePool is false", () => {
    render(
      <CalendarConfigRow
        locations={LOCATIONS}
        swimmers={SWIMMERS}
        locationId="loc-1"
        durationMinutes={30}
        swimmerIds={[]}
        isLoading={false}
        swimmerErrorNonce={0}
        hasHomePool={false}
        onLocationChange={() => {}}
        onDurationChange={() => {}}
        onSwimmersChange={() => {}}
      />,
    );
    const nudge = screen.getByTestId("pool-row-home-pool-nudge");
    expect(nudge).toHaveTextContent(/have a pool at home\?/i);
    const link = within(nudge).getByRole("link", { name: /add your home pool/i });
    expect(link).toHaveAttribute("href", "/account/pools");
  });

  it("hides the Add your home pool nudge when hasHomePool is true", () => {
    render(
      <CalendarConfigRow
        locations={LOCATIONS}
        swimmers={SWIMMERS}
        locationId="loc-1"
        durationMinutes={30}
        swimmerIds={[]}
        isLoading={false}
        swimmerErrorNonce={0}
        hasHomePool
        onLocationChange={() => {}}
        onDurationChange={() => {}}
        onSwimmersChange={() => {}}
      />,
    );
    expect(screen.queryByTestId("pool-row-home-pool-nudge")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// BookCalendarContent
// ---------------------------------------------------------------------------

import BookCalendarContent from "../content/BookCalendarContent/BookCalendarContent";

describe("BookCalendarContent", () => {
  beforeEach(() => {
    vi.mocked(actions.fetchRangeAction).mockResolvedValue(null);
    vi.mocked(actions.findFirstAvailableDayAction).mockResolvedValue(null);
  });

  it("calls findFirstAvailableDayAction on initial render", async () => {
    await act(async () => {
      render(
        <BookCalendarContent
          householdId="household-1"
          locations={LOCATIONS}
          swimmers={[]}
          isViewer={false}
        />,
      );
    });
    expect(actions.findFirstAvailableDayAction).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: "loc-1" }),
    );
  });

  it("shows viewer message when isViewer=true", async () => {
    await act(async () => {
      render(
        <BookCalendarContent
          householdId="household-1"
          locations={LOCATIONS}
          swimmers={SWIMMERS}
          isViewer={true}
        />,
      );
    });
    expect(
      screen.getByText(/Booking is for household owners and managers/),
    ).toBeInTheDocument();
  });

  it("shows no-pools message when locations=[]", () => {
    render(
      <BookCalendarContent
        householdId="household-1"
        locations={[]}
        swimmers={SWIMMERS}
        isViewer={false}
      />,
    );
    expect(screen.getByText(/No pools configured/)).toBeInTheDocument();
  });

  it("preselects the location passed in preselectedLocationId over the first one in the list", async () => {
    // The booking page (apps/web/src/app/dashboard/book/page.tsx) hands
    // down locations[0] as the preselect, and GET /locations returns
    // rows ordered by (is_default DESC, sort_order ASC). So "preselect
    // the coach's default" is realised by passing the default's id as
    // preselectedLocationId. Prove BookCalendarContent honors that
    // input end-to-end by routing the initial availability fetch to
    // loc-2, not the sibling loc-1 that lives at the list head here.
    await act(async () => {
      render(
        <BookCalendarContent
          householdId="household-1"
          locations={LOCATIONS}
          swimmers={SWIMMERS}
          isViewer={false}
          preselectedLocationId="loc-2"
        />,
      );
    });
    expect(actions.findFirstAvailableDayAction).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: "loc-2" }),
    );
  });
});

// ---------------------------------------------------------------------------
// BookSetupCard — swimmer chips
// ---------------------------------------------------------------------------

import BookSetupCard from "../content/BookCalendarContent/BookSetupCard";

const SETUP_CARD_SWIMMERS = [
  { id: "s-1", firstName: "Maya", lastName: "Smith", displayName: "Maya" },
  { id: "s-2", firstName: "Kai", lastName: "Smith", displayName: "Kai" },
];

function renderSetupCard(swimmerIds: string[]) {
  return render(
    <BookSetupCard
      locations={[{ id: "loc-1", name: "Sunset Pool", isHomePool: true }]}
      swimmers={SETUP_CARD_SWIMMERS}
      locationId="loc-1"
      durationMinutes={30}
      swimmerIds={swimmerIds}
      bookingBlock={null}
      shortLessonName={null}
      alwaysChargeOneKidRate={false}
      swimmerErrorNonce={0}
      onLocationChange={() => {}}
      onDurationChange={() => {}}
      onSwimmersChange={() => {}}
    />,
  );
}

describe("BookSetupCard — swimmer chips", () => {
  it("renders aria-pressed state and a check icon on the selected chip only", () => {
    renderSetupCard([SETUP_CARD_SWIMMERS[0]!.id]);
    const mayaBtn = screen.getByRole("button", { name: "Maya Smith" });
    const kaiBtn = screen.getByRole("button", { name: "Kai Smith" });
    expect(mayaBtn).toHaveAttribute("aria-pressed", "true");
    expect(kaiBtn).toHaveAttribute("aria-pressed", "false");
    expect(mayaBtn.querySelector("svg")).not.toBeNull();
    expect(kaiBtn.querySelector("svg")).toBeNull();
  });

  it("uses one uniform chip style with no per-swimmer tints", () => {
    // Both unselected chips share the exact same class list.
    const first = renderSetupCard([]);
    const unselectedMaya = screen.getByRole("button", { name: "Maya Smith" }).getAttribute("class");
    const unselectedKai = screen.getByRole("button", { name: "Kai Smith" }).getAttribute("class");
    expect(unselectedMaya).toBe(unselectedKai);

    // Guard against the old dark: + arbitrary-hex tint pattern coming back —
    // in that pattern Tailwind's dark: variant keyed off the OS, not the
    // site's data-theme, so light-mode chips picked up dark tints.
    const chipButtons = first.container.querySelectorAll('[data-testid="swimmer-picker"] button');
    expect(chipButtons.length).toBe(2);
    for (const button of chipButtons) {
      const className = button.getAttribute("class") ?? "";
      expect(className).not.toMatch(/\bdark:/);
      expect(className).not.toMatch(/\[#[0-9A-Fa-f]{3,8}\]/);
    }
    first.unmount();

    // Both selected chips share the exact same class list, and both use the
    // shared heading/background tokens — not an index-based palette.
    renderSetupCard(SETUP_CARD_SWIMMERS.map((swimmer) => swimmer.id));
    const selectedMaya = screen.getByRole("button", { name: "Maya Smith" }).getAttribute("class") ?? "";
    const selectedKai = screen.getByRole("button", { name: "Kai Smith" }).getAttribute("class") ?? "";
    expect(selectedMaya).toBe(selectedKai);
    expect(selectedMaya).toContain("bg-heading");
    expect(selectedMaya).toContain("text-background");
    expect(selectedMaya).toContain("border-heading");
  });
});
