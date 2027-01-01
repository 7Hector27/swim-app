import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

import type { ParentSwimmer } from "@swim-app/shared";

// Freeze "now" to a point before every slot in the fixture (which sits
// on 2026-11-02 and later). Without this, the real wall clock creeps
// toward the fixture week, interacts with maxBookableDateLA(Date.now())
// inside BookCalendarContent, and shifts classifyBatchPick's past-slot
// cutoff between runs — a classic nondeterminism source. Only Date is
// faked so testing-library's waitFor keeps running real setTimeout
// (the preview debounce still fires naturally).
const FROZEN_NOW = new Date("2026-10-20T18:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FROZEN_NOW);
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
  if (typeof Element.prototype.scrollIntoView !== "function") {
    Element.prototype.scrollIntoView = vi.fn();
  }
  vi.clearAllMocks();
  // Default preview resolution so a test that never customizes the mock
  // (e.g., the taken-by-picks tests, which only read client-side
  // classification state) does not crash when the 350ms debounced
  // previewBatchAction fires and `await mock()` returns `undefined`.
  // The `.kind === "ok"` branch takes an empty picks array, so no
  // flagged state leaks into the DOM.
  mockPreview.mockResolvedValue({
    kind: "ok",
    data: { picks: [], needsApproval: false, holdId: null },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const { mockFetchRange, mockFirstAvail, mockFirstWeekday, mockPreview, mockSubmit } = vi.hoisted(() => ({
  mockFetchRange: vi.fn(),
  mockFirstAvail: vi.fn(),
  mockFirstWeekday: vi.fn(),
  mockPreview: vi.fn(),
  mockSubmit: vi.fn(),
}));

vi.mock("../content/BookCalendarContent/actions", () => ({
  fetchRangeAction: mockFetchRange,
  fetchMonthRangeAction: vi.fn(),
  findFirstAvailableDayAction: mockFirstAvail,
  findFirstOpenWeekdayAction: mockFirstWeekday,
  createBookingAction: vi.fn(),
  previewBatchAction: mockPreview,
  submitBatchAction: mockSubmit,
}));

import BookCalendarContent from "../content/BookCalendarContent";

const HOUSEHOLD_ID = "11111111-1111-1111-1111-111111111111";
const LOCATION_ID = "33333333-3333-3333-3333-333333333333";

const swimmers: ParentSwimmer[] = [
  {
    id: "22222222-2222-2222-2222-222222222222",
    firstName: "Alex",
    lastName: "Smith",
    birthDate: "2016-01-01",
    sex: "female",
    isPublic: false,
    createdAt: "2024-01-01T00:00:00Z",
    updatedAt: "2024-01-01T00:00:00Z",
    clubs: [],
    currentLeagues: [],
  },
];

const locations = [{ id: LOCATION_ID, name: "Egret Park", isHomePool: true }];

// 2026-11-02 (Mon) 3:00 PM PST = 2026-11-02T23:00:00Z
// 2026-11-02 (Mon) 3:15 PM PST = 2026-11-02T23:15:00Z
// 2026-11-02 (Mon) 3:30 PM PST = 2026-11-02T23:30:00Z
// 2026-11-02 (Mon) 3:45 PM PST = 2026-11-02T23:45:00Z
// 2026-11-02 (Mon) 4:00 PM PST = 2026-11-03T00:00:00Z
// 2026-11-04 (Wed) 3:00 PM PST = 2026-11-04T23:00:00Z
// 2026-11-09 (Mon) 3:00 PM PST = 2026-11-09T23:00:00Z
// 2026-11-11 (Wed) 3:00 PM PST = 2026-11-11T23:00:00Z
const WEEK_DATA = {
  needsApproval: false,
  maxDailyLessonMinutes: 240,
  bookingMaxAdvanceWeeks: 52,
  days: [
    {
      date: "2026-11-02",
      dayState: "open" as const,
      openCount: 5,
      totalCount: 5,
      teachingWindows: [{ start: "15:00", end: "17:00" }],
      slots: [
        { startsAt: "2026-11-02T23:00:00.000Z", state: "available" as const },
        { startsAt: "2026-11-02T23:15:00.000Z", state: "available" as const },
        { startsAt: "2026-11-02T23:30:00.000Z", state: "available" as const },
        { startsAt: "2026-11-02T23:45:00.000Z", state: "available" as const },
        { startsAt: "2026-11-03T00:00:00.000Z", state: "available" as const },
      ],
    },
    {
      date: "2026-11-04",
      dayState: "open" as const,
      openCount: 1,
      totalCount: 1,
      teachingWindows: [{ start: "15:00", end: "17:00" }],
      slots: [{ startsAt: "2026-11-04T23:00:00.000Z", state: "available" as const }],
    },
    {
      date: "2026-11-09",
      dayState: "open" as const,
      openCount: 1,
      totalCount: 1,
      teachingWindows: [{ start: "15:00", end: "17:00" }],
      slots: [{ startsAt: "2026-11-09T23:00:00.000Z", state: "available" as const }],
    },
    {
      date: "2026-11-11",
      dayState: "open" as const,
      openCount: 1,
      totalCount: 1,
      teachingWindows: [{ start: "15:00", end: "17:00" }],
      slots: [{ startsAt: "2026-11-11T23:00:00.000Z", state: "available" as const }],
    },
  ],
};

async function renderCalendar() {
  mockFirstAvail.mockResolvedValue({
    firstAvailableDate: "2026-11-02",
    weekData: WEEK_DATA,
  });
  mockFetchRange.mockResolvedValue(WEEK_DATA);
  // The recurring weekday picker calls findFirstOpenWeekdayAction;
  // return the current week's matching day so the time grid lands on
  // one of the fixture's slot dates (Mon → 2026-11-02, Wed → 2026-11-04).
  mockFirstWeekday.mockImplementation(
    async ({ weekday }: { weekday: number }) => {
      const day = WEEK_DATA.days.find(
        (candidate) =>
          new Intl.DateTimeFormat("en-US", {
            timeZone: "America/Los_Angeles",
            weekday: "short",
          }).format(new Date(`${candidate.date}T12:00:00Z`)) ===
          ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][weekday],
      );
      if (day === undefined) return null;
      return { date: day.date, weekData: WEEK_DATA };
    },
  );
  const utils = render(
    <BookCalendarContent
      householdId={HOUSEHOLD_ID}
      locations={locations}
      swimmers={swimmers}
      isViewer={false}
    />,
  );
  await screen.findAllByRole(
    "button",
    { name: /3:00 PM/i },
    { timeout: 5000 },
  );
  return utils;
}

// Helper: find the first slot button matching a time label in the time
// grid for the currently-focused day (the v2 Multi/Recurring UI only
// renders one day's time grid at a time).
function firstSlotButton(timeLabel: RegExp): HTMLElement {
  const matches = screen.getAllByRole("button", { name: timeLabel });
  return matches[0]!;
}

// Tap the day card for a specific LA date (v2 Multi day picker).
function selectDayCard(date: string) {
  const card = document.querySelector<HTMLElement>(`[data-date="${date}"]`);
  if (card !== null) fireEvent.click(card);
}

// Tap the weekday pill in the Recurring controls.
function selectWeekday(weekday: number) {
  const pill = document.querySelector<HTMLElement>(`[data-weekday="${weekday}"]`);
  if (pill !== null) fireEvent.click(pill);
}

// Type a length into the Recurring controls.
function selectWeeks(weeks: number) {
  fireEvent.change(screen.getByRole("spinbutton", { name: "Number of weeks" }), {
    target: { value: String(weeks) },
  });
}

// Recurring v2 resolves the start date asynchronously (findFirst-
// OpenWeekdayAction hops forward up to 8 weeks). Wait for the time grid
// to land before tapping a slot in it.
async function waitForTimeGrid() {
  await screen.findAllByRole("button", { name: /3:00 PM/i });
}

// ── Mode switch ────────────────────────────────────────────────────────────

describe("BookCalendarContent — mode switch", () => {
  it("defaults to Single and switches to Multiple / Recurring", async () => {
    await renderCalendar();
    expect(screen.getByTestId("mode-single").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByTestId("mode-multiple"));
    expect(screen.getByTestId("mode-multiple").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByTestId("mode-recurring"));
    expect(screen.getByTestId("mode-recurring").getAttribute("aria-checked")).toBe("true");
  });

  it("labels the batch mode button as Multiple dates", async () => {
    await renderCalendar();
    expect(screen.getByTestId("mode-multiple")).toHaveTextContent(/^Multiple dates$/);
  });

  it("asks for confirmation when switching modes with picks in progress", async () => {
    await renderCalendar();
    fireEvent.click(screen.getByTestId("mode-multiple"));
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    fireEvent.click(screen.getByTestId("mode-recurring"));
    const discardHeading = screen.getByText("Switch booking mode?");
    const discardDialog = discardHeading.closest("dialog");
    expect(discardDialog).toHaveAttribute("open");
    expect(screen.getByTestId("mode-multiple").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Switch and clear" }));
    expect(screen.getByTestId("mode-recurring").getAttribute("aria-checked")).toBe("true");
  });
});

// ── Multi mode — picks + bar ───────────────────────────────────────────────

describe("Multi mode — picks and confirm bar", () => {
  it("picks on different days feed into the confirm bar totals and Book N label", async () => {
    await renderCalendar();
    fireEvent.click(screen.getByTestId("mode-multiple"));
    fireEvent.click(screen.getByRole("button", { name: /60 min/i }));
    await waitFor(() =>
      expect(screen.getAllByRole("button", { name: /3:00 PM/i }).length).toBeGreaterThan(0),
    );
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    selectDayCard("2026-11-04");
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));

    await waitFor(() => {
      expect(screen.getByTestId("confirm-bar-title").textContent).toMatch(/2\s*lessons/i);
    });
    expect(screen.getByTestId("confirm-bar-title").textContent).toMatch(/Nov 2/);
    expect(screen.getByTestId("confirm-bar-title").textContent).toMatch(/Nov 4/);
    expect(screen.getByTestId("confirm-single").textContent).toMatch(/Book\s*2/);
    expect(screen.getByTestId("confirm-bar-subtitle").textContent).toMatch(/\$240/);
  });

  it("tapping a second time on the same day replaces the pick (not add)", async () => {
    await renderCalendar();
    fireEvent.click(screen.getByTestId("mode-multiple"));
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    fireEvent.click(firstSlotButton(/^3:30 PM$/i));
    await waitFor(() => {
      expect(screen.getByTestId("confirm-bar-title").textContent).toMatch(/1\s*lesson/i);
    });
    expect(screen.getByTestId("confirm-single").textContent).toMatch(/Book\s*1/);
    const rows = screen.getByTestId("book-dates-list").querySelectorAll("li");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toMatch(/3:30\s*PM/i);
  });

  it("removes a pick via the X in Your dates", async () => {
    await renderCalendar();
    fireEvent.click(screen.getByTestId("mode-multiple"));
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    selectDayCard("2026-11-04");
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    await waitFor(() => {
      expect(screen.getByTestId("book-dates-list").querySelectorAll("li")).toHaveLength(2);
    });
    const removeButtons = screen.getAllByTestId("dates-list-remove");
    fireEvent.click(removeButtons[0]!);
    await waitFor(() => {
      expect(screen.getByTestId("book-dates-list").querySelectorAll("li")).toHaveLength(1);
    });
  });

  it("a single pick is enough to open Review and submit", async () => {
    await renderCalendar();
    fireEvent.click(screen.getByTestId("mode-multiple"));
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    mockPreview.mockResolvedValue({
      kind: "ok",
      data: {
        needsApproval: false,
        picks: [
          { index: 0, startsAt: "2026-11-02T23:00:00.000Z", durationMinutes: 30, state: "available" },
        ],
      },
    });
    fireEvent.click(screen.getByTestId("confirm-single"));
    await screen.findByTestId("review-sheet");
    await waitFor(() => {
      expect((screen.getByTestId("review-book") as HTMLButtonElement).disabled).toBe(false);
    });
  });
});

// ── Recurring mode — pattern + schedule ────────────────────────────────────

describe("Recurring mode — pattern and schedule", () => {
  it("picking a weekday + time renders the schedule and bar totals", async () => {
    await renderCalendar();
    fireEvent.click(screen.getByTestId("mode-recurring"));
    selectWeekday(1); // Monday
    await waitForTimeGrid();
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));

    await waitFor(() => {
      expect(screen.getByTestId("confirm-bar-title").textContent).toMatch(/Mondays/);
    });
    expect(screen.getByTestId("confirm-bar-title").textContent).toMatch(/3:00 PM/);
    await waitFor(() => {
      expect(screen.getByTestId("recurring-schedule")).toBeInTheDocument();
    });
  });

  it("tapping a different weekday clears the previous pattern (v2 one-pair rule)", async () => {
    await renderCalendar();
    fireEvent.click(screen.getByTestId("mode-recurring"));
    selectWeekday(1);
    await waitForTimeGrid();
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    await waitFor(() => {
      expect(screen.getByTestId("confirm-bar-title").textContent).toMatch(/Mondays/);
    });
    selectWeekday(3);
    await waitFor(() => {
      expect(screen.getByTestId("confirm-bar-title").textContent).toMatch(
        /Pick a weekday and time/i,
      );
    });
    expect(screen.queryByTestId("recurring-schedule")).toBeNull();
  });

  it("changing the number of weeks changes the lesson total and last lesson", async () => {
    await renderCalendar();
    fireEvent.click(screen.getByTestId("mode-recurring"));
    selectWeekday(1);
    await waitForTimeGrid();
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    await waitFor(() => {
      expect(screen.getByTestId("confirm-bar-title").textContent).toMatch(/4 lessons/i);
    });
    selectWeeks(8);
    await waitFor(() => {
      expect(screen.getByTestId("confirm-bar-title").textContent).toMatch(/8 lessons/i);
    });
    expect(screen.getByText("Last lesson Mon, Dec 21")).toBeInTheDocument();
  });

  it("start date anchors to the picked week, not the system now", async () => {
    await renderCalendar();
    fireEvent.click(screen.getByTestId("mode-recurring"));
    selectWeekday(1);
    await waitForTimeGrid();
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    await waitFor(() => {
      expect(mockPreview).toHaveBeenCalled();
    });
    const lastCall = mockPreview.mock.calls.at(-1);
    expect(lastCall?.[0]).toMatchObject({
      mode: "weekly",
      startDate: "2026-11-02",
    });
  });
});

// ── Review sheet ───────────────────────────────────────────────────────────

describe("Review sheet", () => {
  it("opens the sheet, flags a bad pick, suggestion resolves it", async () => {
    await renderCalendar();
    fireEvent.click(screen.getByTestId("mode-multiple"));
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    selectDayCard("2026-11-04");
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));

    mockPreview.mockResolvedValue({
      kind: "ok",
      data: {
        needsApproval: false,
        picks: [
          { index: 0, startsAt: "2026-11-02T23:00:00.000Z", durationMinutes: 30, state: "available" },
          {
            index: 1,
            startsAt: "2026-11-04T23:00:00.000Z",
            durationMinutes: 30,
            state: "blocked_time",
            reason: "coach_vacation",
            suggestions: [{ startsAt: "2026-11-04T23:30:00.000Z" }],
          },
        ],
      },
    });

    fireEvent.click(screen.getByTestId("confirm-single"));
    const sheet = await screen.findByTestId("review-sheet");
    expect(sheet).toHaveAttribute("open");

    const suggestionWrapper = await screen.findByTestId("suggestions-1");
    expect((screen.getByTestId("review-book") as HTMLButtonElement).disabled).toBe(true);

    mockPreview.mockResolvedValueOnce({
      kind: "ok",
      data: {
        needsApproval: false,
        picks: [
          { index: 0, startsAt: "2026-11-02T23:00:00.000Z", durationMinutes: 30, state: "available" },
          { index: 1, startsAt: "2026-11-04T23:30:00.000Z", durationMinutes: 30, state: "available" },
        ],
      },
    });

    fireEvent.click(suggestionWrapper.querySelector("button") as HTMLButtonElement);
    await waitFor(() => {
      expect((screen.getByTestId("review-book") as HTMLButtonElement).disabled).toBe(false);
    });
  });

  it("422 conflict re-renders the sheet with flagged picks and keeps Book disabled", async () => {
    await renderCalendar();
    fireEvent.click(screen.getByTestId("mode-multiple"));
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    selectDayCard("2026-11-04");
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    mockPreview.mockResolvedValue({
      kind: "ok",
      data: {
        needsApproval: false,
        picks: [
          { index: 0, startsAt: "2026-11-02T23:00:00.000Z", durationMinutes: 30, state: "available" },
          { index: 1, startsAt: "2026-11-04T23:00:00.000Z", durationMinutes: 30, state: "available" },
        ],
      },
    });
    fireEvent.click(screen.getByTestId("confirm-single"));
    const bookBtn = await screen.findByTestId("review-book");
    await waitFor(() => {
      expect((bookBtn as HTMLButtonElement).disabled).toBe(false);
    });
    mockSubmit.mockResolvedValueOnce({
      kind: "conflict",
      data: {
        error: "picks_conflict" as const,
        conflicts: [
          {
            index: 1,
            startsAt: "2026-11-04T23:00:00.000Z",
            state: "unavailable",
            reason: "slot_taken_since_preview",
          },
        ],
      },
    });
    await act(async () => {
      fireEvent.click(bookBtn);
    });
    await screen.findByText(/no longer available/i);
    expect((screen.getByTestId("review-book") as HTMLButtonElement).disabled).toBe(true);
  });
});

// ── Changing settings keeps the current week ───────────────────────────────

describe("Changing settings keeps the current week", () => {
  it("navigates three weeks ahead, changes length, stays on that week and refetches it", async () => {
    await renderCalendar();

    const nextWeek = screen.getByLabelText(/Next week/i);
    await act(async () => {
      fireEvent.click(nextWeek);
    });
    await act(async () => {
      fireEvent.click(nextWeek);
    });
    await act(async () => {
      fireEvent.click(nextWeek);
    });
    await waitFor(() => {
      expect(screen.getByTestId("calendar-month-label")).toHaveTextContent(
        "November 2026",
      );
    });

    mockFetchRange.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /45 min/i }));
    });
    await waitFor(() => {
      expect(mockFetchRange).toHaveBeenCalled();
    });
    expect(mockFetchRange).toHaveBeenCalledWith(
      expect.objectContaining({
        view: "week",
        date: "2026-11-23",
        durationMinutes: 45,
      }),
    );
    expect(screen.getByTestId("calendar-month-label")).toHaveTextContent(
      "November 2026",
    );
    expect(mockFirstAvail).toHaveBeenCalledTimes(1);
  });
});

// ── Batch success refreshes the calendar ───────────────────────────────────

describe("Batch success refreshes the calendar", () => {
  it("the booked week refetches after submit; next-week nav also refetches", async () => {
    await renderCalendar();
    fireEvent.click(screen.getByTestId("mode-multiple"));
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    selectDayCard("2026-11-04");
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));

    mockPreview.mockResolvedValue({
      kind: "ok",
      data: {
        needsApproval: false,
        picks: [
          { index: 0, startsAt: "2026-11-02T23:00:00.000Z", durationMinutes: 30, state: "available" },
          { index: 1, startsAt: "2026-11-04T23:00:00.000Z", durationMinutes: 30, state: "available" },
        ],
      },
    });

    fireEvent.click(screen.getByTestId("confirm-single"));
    await screen.findByTestId("review-sheet");

    mockSubmit.mockResolvedValueOnce({
      kind: "ok",
      data: {
        batchId: "11111111-2222-3333-4444-555555555555",
        mode: "manual" as const,
        lessonIds: ["l1", "l2"],
        confirmedCount: 2,
        pendingCount: 0,
      },
    });

    const bookBtn = await screen.findByTestId("review-book");
    await waitFor(() => {
      expect((bookBtn as HTMLButtonElement).disabled).toBe(false);
    });
    await act(async () => {
      fireEvent.click(bookBtn);
    });
    await screen.findByTestId("batch-success");

    fireEvent.click(screen.getByRole("button", { name: /Back to calendar/i }));

    const WEEK_DATA_B = {
      needsApproval: false,
      maxDailyLessonMinutes: 240,
      bookingMaxAdvanceWeeks: 52,
      days: [
        {
          date: "2026-11-09",
          dayState: "open" as const,
          openCount: 0,
          totalCount: 1,
          teachingWindows: [{ start: "15:00", end: "15:30" }],
          slots: [
            { startsAt: "2026-11-09T23:00:00.000Z", state: "unavailable" as const },
          ],
        },
      ],
    };
    mockFetchRange.mockResolvedValueOnce(WEEK_DATA_B);

    fireEvent.click(screen.getByLabelText(/Next week/i));
    await waitFor(() => {
      expect(screen.getByTestId("book-empty-day")).toBeInTheDocument();
    });
  });
});

// ── Canonical lesson formatter (lives inside the Review sheet) ─────────────

describe("Canonical lesson formatter", () => {
  it("Review sheet rows read Mon, Nov 2 · 3:00 to 3:30 PM · 30 min", async () => {
    await renderCalendar();
    fireEvent.click(screen.getByTestId("mode-multiple"));
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    selectDayCard("2026-11-04");
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));

    mockPreview.mockResolvedValue({
      kind: "ok",
      data: {
        needsApproval: false,
        picks: [
          { index: 0, startsAt: "2026-11-02T23:00:00.000Z", durationMinutes: 30, state: "available" },
          { index: 1, startsAt: "2026-11-04T23:00:00.000Z", durationMinutes: 30, state: "available" },
        ],
      },
    });
    fireEvent.click(screen.getByTestId("confirm-single"));
    const sheet = await screen.findByTestId("review-sheet");
    await waitFor(() => {
      expect(sheet.textContent).toMatch(/Mon.*Nov 2.*3:00 to 3:30 PM.*30 min/i);
    });
    expect(sheet.textContent).toMatch(/Wed.*Nov 4.*3:00 to 3:30 PM.*30 min/i);
  });
});

// ── Viewer ─────────────────────────────────────────────────────────────────

describe("Viewer", () => {
  it("shows the viewer message when isViewer=true", () => {
    render(
      <BookCalendarContent
        householdId={HOUSEHOLD_ID}
        locations={locations}
        swimmers={swimmers}
        isViewer={true}
      />,
    );
    expect(
      screen.getByText(/Booking is for household owners and managers/i),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("mode-switch")).not.toBeInTheDocument();
  });
});

// ── No-swimmer feedback ────────────────────────────────────────────────────

describe("No-swimmer feedback", () => {
  const twoSwimmers: ParentSwimmer[] = [
    {
      id: "22222222-2222-2222-2222-222222222222",
      firstName: "Alex",
      lastName: "Smith",
      birthDate: "2016-01-01",
      sex: "female",
      isPublic: false,
      createdAt: "2024-01-01T00:00:00Z",
      updatedAt: "2024-01-01T00:00:00Z",
      clubs: [],
      currentLeagues: [],
    },
    {
      id: "22222222-2222-2222-2222-222222222223",
      firstName: "Jamie",
      lastName: "Smith",
      birthDate: "2018-01-01",
      sex: "male",
      isPublic: false,
      createdAt: "2024-01-01T00:00:00Z",
      updatedAt: "2024-01-01T00:00:00Z",
      clubs: [],
      currentLeagues: [],
    },
  ];

  it("Multi: tapping a slot without a swimmer scrolls to the picker and flags it", async () => {
    mockFirstAvail.mockResolvedValue({
      firstAvailableDate: "2026-11-02",
      weekData: WEEK_DATA,
    });
    mockFetchRange.mockResolvedValue(WEEK_DATA);
    render(
      <BookCalendarContent
        householdId={HOUSEHOLD_ID}
        locations={locations}
        swimmers={twoSwimmers}
        isViewer={false}
      />,
    );
    await screen.findAllByRole("button", { name: /3:00 PM/i }, { timeout: 5000 });
    fireEvent.click(screen.getByTestId("mode-multiple"));

    const picker = screen.getByTestId("swimmer-picker");
    const scrollSpy = vi.fn();
    picker.scrollIntoView = scrollSpy;

    fireEvent.click(firstSlotButton(/^3:00 PM$/i));

    await waitFor(() => {
      expect(picker.className).toMatch(/ring-2/);
    });
    expect(scrollSpy).toHaveBeenCalled();
    expect(screen.getByTestId("swimmer-error").textContent).toMatch(
      /pick who['\u2019]s swimming first\./i,
    );
  });
});

