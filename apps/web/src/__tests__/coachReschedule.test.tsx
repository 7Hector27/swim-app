import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CoachLessonDetail,
  LessonLocation,
  WeekAvailabilityResponse,
} from "@swim-app/shared";

const { mockFetchRange, mockWeekLessons, mockMove, mockCancel } = vi.hoisted(() => ({
  mockFetchRange: vi.fn(),
  mockWeekLessons: vi.fn(),
  mockMove: vi.fn(),
  mockCancel: vi.fn(),
}));

vi.mock("../content/BookCalendarContent/actions", () => ({ fetchRangeAction: mockFetchRange }));
vi.mock("../content/CoachBookLessonContent/actions", () => ({
  fetchCoachWeekLessonsAction: mockWeekLessons,
}));
vi.mock("../content/CoachRescheduleContent/actions", () => ({
  coachRescheduleLessonAction: mockMove,
  coachCancelLessonAction: mockCancel,
}));

import CoachRescheduleContent from "../content/CoachRescheduleContent";
import { laDateTimeToUtcIso } from "../components/CoachTimePicker/helpers";
import { addDays, mondayOf } from "../lib/calendarDate";

// The suite clock is pinned to Monday, Oct 26, 2026, 10:00 AM in LA.
const TODAY = "2026-10-26";
const LESSON_ID = "aaaaaaaa-0000-0000-0000-000000000001";
const HOME_POOL_ID = "eeeeeeee-0000-0000-0000-000000000005";
const PARK_ID = "eeeeeeee-0000-0000-0000-000000000006";
const CURRENT = laDateTimeToUtcIso("2026-10-27", "16:00");

const lesson = {
  id: LESSON_ID,
  householdId: "dddddddd-0000-0000-0000-000000000004",
  householdName: "Carbajal household",
  locationId: HOME_POOL_ID,
  locationName: "Carbajal Home Pool",
  isHomePool: true,
  startsAt: CURRENT,
  durationMinutes: 30,
  status: "approved",
  swimmers: [{ swimmerId: "swimmer-1", firstName: "Timmy", lastName: "Carbajal" }],
  chargeAmountCents: 6000,
} as unknown as CoachLessonDetail;

const locations = [
  { id: HOME_POOL_ID, name: "Carbajal Home Pool", isHomePool: true, isActive: true, isDefaultHomePool: true, priority: 999 },
  { id: PARK_ID, name: "Egret Park", isHomePool: false, isActive: true, isDefaultHomePool: false, priority: 1 },
] as unknown as LessonLocation[];

const NO_WARNINGS = {
  outsideHours: false,
  maxAdvanceExceeded: false,
  travelBufferViolated: false,
  dailyCapExceeded: false,
  blockedTimeOverlap: false,
};

// Tuesday has the lesson's own slot plus 4:15. Wednesday has 5:00 and 5:15.
const OPEN_TIMES: Record<string, string[]> = {
  "2026-10-27": ["16:00", "16:15"],
  "2026-10-28": ["17:00", "17:15"],
};

function weekOf(date: string): WeekAvailabilityResponse {
  const monday = mondayOf(date);
  return {
    needsApproval: false,
    days: Array.from({ length: 7 }, (_, index) => {
      const dayDate = addDays(monday, index);
      const times = OPEN_TIMES[dayDate] ?? [];
      return {
        date: dayDate,
        dayState: times.length > 0 ? "open" : "closed",
        openCount: times.length,
        totalCount: times.length,
        teachingWindows: [],
        slots: times.map((time) => ({
          startsAt: laDateTimeToUtcIso(dayDate, time),
          state: "available",
        })),
      };
    }),
  } as unknown as WeekAvailabilityResponse;
}

function renderPage(overrides: Partial<CoachLessonDetail> = {}) {
  render(
    <CoachRescheduleContent
      lesson={{ ...lesson, ...overrides }}
      locations={locations}
      bookingMaxAdvanceWeeks={10}
      bookingMinAdvanceHours={16}
      today={TODAY}
    />,
  );
}

async function pickWednesdayAtFive() {
  fireEvent.click(await screen.findByRole("button", { name: "Wednesday, Oct 28, 2 open" }));
  fireEvent.click(screen.getByRole("button", { name: "5:00 PM" }));
}

async function pickCustomTime(time: string) {
  await screen.findByRole("group", { name: "Days" });
  fireEvent.click(screen.getByRole("button", { name: "Pick a custom time" }));
  fireEvent.change(await screen.findByLabelText("Time"), { target: { value: time } });
  fireEvent.click(screen.getByRole("button", { name: "Use this time" }));
}

function sentAcknowledgements(callIndex: number): unknown {
  const formData = mockMove.mock.calls[callIndex]?.[1] as FormData;
  return JSON.parse(String(formData.get("acknowledgedWarnings")));
}

function priceRow(): HTMLElement {
  const row = screen.getByText("Price").parentElement;
  if (row === null) throw new Error("Expected a Price row.");
  return row;
}

beforeEach(() => {
  mockFetchRange.mockReset().mockImplementation(async ({ date }: { date: string }) => weekOf(date));
  mockWeekLessons.mockReset().mockResolvedValue([]);
  mockMove.mockReset().mockResolvedValue({ status: "idle" });
  mockCancel.mockReset().mockResolvedValue({ status: "idle" });
});
afterEach(cleanup);

describe("CoachRescheduleContent", () => {
  it("shows the current slot but doesn't let it be picked", async () => {
    renderPage();
    const tuesday = await screen.findByRole("button", {
      name: "Tuesday, Oct 27, 1 open, lesson now at 4:00 PM",
    });
    expect(tuesday).toHaveTextContent("Now 4:00");
    fireEvent.click(tuesday);
    expect(screen.getByRole("button", { name: "4:00 PM, current time" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "4:15 PM" })).toBeEnabled();
  });

  it("asks for times without the notice rule and without the lesson itself", async () => {
    renderPage();
    await screen.findByRole("group", { name: "Days" });
    expect(mockFetchRange).toHaveBeenCalledWith(
      expect.objectContaining({
        excludeLessonId: LESSON_ID,
        coachBypassNotice: true,
        locationId: HOME_POOL_ID,
        durationMinutes: 30,
      }),
    );
  });

  it("fills in From, To, and the button once a time is picked", async () => {
    renderPage();
    const from = screen.getByTestId("move-from");
    expect(from).toHaveTextContent("Tue, Oct 27");
    expect(from).toHaveTextContent("4:00 PM");
    expect(from.querySelector("s")).not.toBeNull();
    expect(screen.getByTestId("move-to")).toHaveTextContent("Not picked yet");
    expect(screen.getByRole("button", { name: "Pick a new time" })).toBeDisabled();

    await pickWednesdayAtFive();
    expect(screen.getByTestId("move-to")).toHaveTextContent("Wed, Oct 28");
    expect(screen.getByTestId("move-to")).toHaveTextContent("5:00 PM");
    expect(screen.getByRole("button", { name: "Move to Wed 5:00 PM" })).toBeEnabled();
  });

  it("lights every slot the lesson covers", async () => {
    renderPage();
    await pickWednesdayAtFive();
    expect(screen.getByRole("button", { name: "5:15 PM" })).toHaveAttribute("data-covered", "true");
  });

  it("sends the picked time, length, and pool", async () => {
    renderPage();
    await pickWednesdayAtFive();
    fireEvent.click(screen.getByRole("button", { name: "Move to Wed 5:00 PM" }));
    await waitFor(() => expect(mockMove).toHaveBeenCalledTimes(1));
    const formData = mockMove.mock.calls[0]?.[1] as FormData;
    expect(Object.fromEntries(formData.entries())).toEqual({
      lessonId: LESSON_ID,
      newStartsAt: laDateTimeToUtcIso("2026-10-28", "17:00"),
      durationMinutes: "30",
      locationId: HOME_POOL_ID,
    });
  });

  it("updates the price when the length changes, and drops the picked time", async () => {
    renderPage();
    await pickWednesdayAtFive();
    expect(priceRow()).toHaveTextContent("No change");
    fireEvent.click(screen.getByRole("button", { name: "Change pool and length" }));
    fireEvent.click(screen.getByRole("radio", { name: "60 min" }));
    expect(priceRow()).toHaveTextContent("$60.00 more");
    expect(screen.getByRole("button", { name: "Pick a new time" })).toBeDisabled();
  });

  it("keeps the price when only the pool changes", async () => {
    renderPage();
    await screen.findByRole("group", { name: "Days" });
    fireEvent.click(screen.getByRole("button", { name: "Change pool and length" }));
    fireEvent.click(screen.getByRole("radio", { name: "Egret Park" }));
    expect(priceRow()).toHaveTextContent("No change");
    await waitFor(() =>
      expect(mockFetchRange).toHaveBeenCalledWith(expect.objectContaining({ locationId: PARK_ID })),
    );
  });

  it("drops a time the server turns down and says why", async () => {
    mockMove.mockResolvedValue({
      status: "error",
      message: "That time isn't available anymore. Pick another one.",
      code: "slot_unavailable",
    });
    renderPage();
    await pickWednesdayAtFive();
    fireEvent.click(screen.getByRole("button", { name: "Move to Wed 5:00 PM" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("isn't available anymore");
    expect(await screen.findByRole("button", { name: "Pick a new time" })).toBeDisabled();
  });

  it("takes a custom time, but not the current one, and ignores the lesson's own overlap", async () => {
    mockWeekLessons.mockResolvedValue([
      { startsAtUtc: CURRENT, durationMinutes: 30, locationName: "Carbajal Home Pool" },
    ]);
    renderPage();
    await screen.findByRole("group", { name: "Days" });
    fireEvent.click(screen.getByRole("button", { name: "Pick a custom time" }));
    // The panel opens on Tuesday at 4:00 PM, the lesson's own time.
    expect(await screen.findByRole("alert")).toHaveTextContent("That's the current time.");
    expect(screen.getByRole("button", { name: "Use this time" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "16:15" } });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use this time" }));
    expect(screen.getByRole("button", { name: "Move to Tue 4:15 PM" })).toBeEnabled();
  });

  it("asks the coach to accept the limits a custom time breaks", async () => {
    mockMove.mockResolvedValueOnce({
      status: "warnings",
      warnings: { ...NO_WARNINGS, outsideHours: true, blockedTimeOverlap: true },
    });
    renderPage();
    await pickCustomTime("06:00");
    fireEvent.click(screen.getByRole("button", { name: "Move to Tue 6:00 AM" }));

    const hoursBox = await screen.findByRole("checkbox", { name: "Outside your teaching hours." });
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(sentAcknowledgements(0)).toEqual(NO_WARNINGS);
    const moveAnyway = await screen.findByRole("button", { name: "Move to Tue 6:00 AM anyway" });
    expect(moveAnyway).toBeDisabled();
    fireEvent.click(hoursBox);
    expect(moveAnyway).toBeDisabled();
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Overlaps a blocked time on your schedule." }),
    );
    fireEvent.click(moveAnyway);
    await waitFor(() => expect(mockMove).toHaveBeenCalledTimes(2));
    expect(sentAcknowledgements(1)).toEqual({
      ...NO_WARNINGS,
      outsideHours: true,
      blockedTimeOverlap: true,
    });
  });

  it("clears the warnings when the length changes", async () => {
    mockMove.mockResolvedValueOnce({
      status: "warnings",
      warnings: { ...NO_WARNINGS, outsideHours: true },
    });
    renderPage();
    await pickCustomTime("06:00");
    fireEvent.click(screen.getByRole("button", { name: "Move to Tue 6:00 AM" }));
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Change pool and length" }));
    fireEvent.click(screen.getByRole("radio", { name: "60 min" }));
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Move to Tue 6:00 AM" }));
    await waitFor(() => expect(mockMove).toHaveBeenCalledTimes(2));
    expect(sentAcknowledgements(1)).toEqual(NO_WARNINGS);
  });

  it("jumps to the week of a chosen date", async () => {
    renderPage();
    await screen.findByRole("group", { name: "Days" });
    expect(screen.getByRole("button", { name: "Jump to a date" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Date to jump to"), { target: { value: "2026-11-11" } });
    expect(await screen.findByText("Nov 9 to 15")).toBeInTheDocument();
  });

  it("goes back to the lesson from Keep current time and the back link", () => {
    renderPage();
    const href = `/coach/lessons/${LESSON_ID}`;
    expect(screen.getByRole("link", { name: "Keep current time" })).toHaveAttribute("href", href);
    expect(screen.getByRole("link", { name: "Lesson" })).toHaveAttribute("href", href);
  });

  it("asks before canceling the lesson", () => {
    const showModal = vi.fn();
    HTMLDialogElement.prototype.showModal = showModal;
    renderPage();
    const card = screen.getByRole("region", { name: "The move" });
    fireEvent.click(within(card).getByRole("button", { name: "Cancel lesson" }));
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(mockCancel).not.toHaveBeenCalled();
  });
});
