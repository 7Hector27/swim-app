import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WeekAvailabilityResponse } from "@swim-app/shared";

import CoachTimePicker from "../components/CoachTimePicker";
import { laDateTimeToUtcIso } from "../components/CoachTimePicker/helpers";
import type { FetchWeek } from "../components/CoachTimePicker/useWeekAvailability";
import { addDays, mondayOf } from "../lib/calendarDate";

// The suite clock is pinned to Monday, Oct 26, 2026, 10:00 AM in LA.
const TODAY = "2026-10-26";

function weekWith(date: string, openDates: string[]): WeekAvailabilityResponse {
  const monday = mondayOf(date);
  return {
    needsApproval: false,
    days: Array.from({ length: 7 }, (_, index) => {
      const dayDate = addDays(monday, index);
      const isOpen = openDates.includes(dayDate);
      return {
        date: dayDate,
        dayState: isOpen ? "open" : "closed",
        openCount: isOpen ? 1 : 0,
        totalCount: isOpen ? 1 : 0,
        teachingWindows: [],
        slots: isOpen
          ? [{ startsAt: laDateTimeToUtcIso(dayDate, "16:30"), state: "available" }]
          : [],
      };
    }),
  } as unknown as WeekAvailabilityResponse;
}

function renderPicker(fetchWeek: FetchWeek, lessons: unknown[] = []) {
  const onPick = vi.fn();
  render(
    <CoachTimePicker
      locationId="pool-1"
      durationMinutes={30}
      today={TODAY}
      picks={[]}
      bookingMaxAdvanceWeeks={10}
      fetchWeek={fetchWeek}
      fetchWeekLessons={async () => lessons as never}
      onPick={onPick}
    />,
  );
  return onPick;
}

afterEach(cleanup);

describe("CoachTimePicker", () => {
  it("disables days off and reports a tapped time", async () => {
    const onPick = renderPicker(async ({ date }) => weekWith(date, ["2026-10-28"]));
    expect(await screen.findByRole("button", { name: "Monday, Oct 26, Day off" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous week" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "4:30 PM" }));
    expect(onPick).toHaveBeenCalledWith(laDateTimeToUtcIso("2026-10-28", "16:30"), false);
  });

  it("opens on the first week with an open time", async () => {
    renderPicker(async ({ date }) => weekWith(date, ["2026-11-11"]));
    expect(
      await screen.findByRole("button", { name: "Wednesday, Nov 11, 1 open" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("In 2 weeks")).toBeInTheDocument();
  });

  it("shows an error with a retry when the week fails to load", async () => {
    const fetchWeek = vi.fn<FetchWeek>().mockResolvedValue(null);
    renderPicker(fetchWeek);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load open times.");
    expect(screen.queryByRole("group", { name: "Days" })).toBeNull();
    fetchWeek.mockImplementation(async ({ date }) => weekWith(date, ["2026-10-28"]));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "4:30 PM" })).toBeInTheDocument();
  });

  it("blocks a custom time that overlaps a lesson at another pool", async () => {
    const onPick = renderPicker(
      async ({ date }) => weekWith(date, ["2026-10-28"]),
      [
        {
          startsAtUtc: laDateTimeToUtcIso("2026-10-28", "16:00"),
          durationMinutes: 30,
          locationName: "Swallows Park",
        },
      ],
    );
    await screen.findByRole("button", { name: "4:30 PM" });
    fireEvent.click(screen.getByRole("button", { name: "Pick a custom time" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Overlaps the .* at Swallows Park/);
    expect(screen.getByRole("button", { name: "Use this time" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "18:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Use this time" }));
    expect(onPick).toHaveBeenCalledWith(laDateTimeToUtcIso("2026-10-28", "18:00"), true);
  });
});
