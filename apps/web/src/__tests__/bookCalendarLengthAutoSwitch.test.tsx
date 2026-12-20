// ADR 043 auto-switch: when the parent toggles a swimmer and the
// running duration no longer fits the new group size, BookCalendarContent
// snaps the duration to the shortest valid length (2 kids → 45, 3 or 4
// → 60) and refreshes the calendar. The bug this test guards:
// 30 min stays selected, the chip greys out, and the calendar keeps
// showing 30-min slot shapes even though the server would refuse the
// booking.

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";

import type { ParentSwimmer } from "@swim-app/shared";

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

const { mockFetchRange, mockFirstAvail, mockPreview } = vi.hoisted(() => ({
  mockFetchRange: vi.fn(),
  mockFirstAvail: vi.fn(),
  mockPreview: vi.fn(),
}));

vi.mock("../content/BookCalendarContent/actions", () => ({
  fetchRangeAction: mockFetchRange,
  fetchMonthRangeAction: vi.fn(),
  findFirstAvailableDayAction: mockFirstAvail,
  createBookingAction: vi.fn(),
  previewBatchAction: mockPreview,
  submitBatchAction: vi.fn(),
}));

import BookCalendarContent from "../content/BookCalendarContent";

const HOUSEHOLD_ID = "11111111-1111-1111-1111-111111111111";
const LOCATION_ID = "33333333-3333-3333-3333-333333333333";
const SWIMMER_1 = "22222222-2222-2222-2222-222222222222";
const SWIMMER_2 = "44444444-4444-4444-4444-444444444444";

// Two swimmers so the test can go from 1-kid (30 min allowed) to 2-kid
// (30 min disallowed) via the swimmer chips.
const swimmers: ParentSwimmer[] = [
  {
    id: SWIMMER_1,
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
    id: SWIMMER_2,
    firstName: "Bea",
    lastName: "Smith",
    birthDate: "2018-01-01",
    sex: "female",
    isPublic: false,
    createdAt: "2024-01-01T00:00:00Z",
    updatedAt: "2024-01-01T00:00:00Z",
    clubs: [],
    currentLeagues: [],
  },
];

const locations = [{ id: LOCATION_ID, name: "Egret Park", isHomePool: true }];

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
  ],
};

async function renderCalendar() {
  mockFirstAvail.mockResolvedValue({
    firstAvailableDate: "2026-11-02",
    weekData: WEEK_DATA,
  });
  mockFetchRange.mockResolvedValue(WEEK_DATA);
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

function lastFetchRangeDuration(): number | undefined {
  const calls = mockFetchRange.mock.calls;
  const last = calls[calls.length - 1]?.[0] as
    | { durationMinutes?: number }
    | undefined;
  return last?.durationMinutes;
}

describe("BookCalendarContent — length auto-switch on swimmer-count change (ADR 043)", () => {
  it("adding a 2nd swimmer while 30 min is selected snaps the length to 45 and refreshes the calendar", async () => {
    await renderCalendar();

    // 30 min is the default. The calendar fetched the first week at
    // 30-minute granularity.
    await waitFor(() => expect(mockFetchRange).toHaveBeenCalled());
    const fetchCountBeforeToggle = mockFetchRange.mock.calls.length;

    // With 2 swimmers rendered, swimmerIds starts empty — tap both chips.
    // Picking Alex (1 kid) keeps 30-min valid; picking Bea takes us to
    // 2 kids, which should trigger the auto-switch.
    const alexChip = screen.getByRole("button", { name: /Alex Smith/i });
    const beaChip = screen.getByRole("button", { name: /Bea Smith/i });

    await act(async () => {
      fireEvent.click(alexChip);
    });
    // Still 1 swimmer; 30 remains valid.
    expect(lastFetchRangeDuration() ?? 30).toBe(30);

    await act(async () => {
      fireEvent.click(beaChip);
    });

    // Auto-switch fired: BookCalendarContent calls handleDurationChange(45),
    // which calls refetchVisibleRange() → fetchRangeAction({ ...,
    // durationMinutes: 45, ... }). The last fetch should be at 45 min.
    await waitFor(() => {
      expect(mockFetchRange.mock.calls.length).toBeGreaterThan(fetchCountBeforeToggle);
      expect(lastFetchRangeDuration()).toBe(45);
    });
  });

  it("removing the 2nd swimmer on 2 kids keeps the current length (no downgrade back to 30)", async () => {
    // Guards against over-eager snapping: once the parent is on 2 kids /
    // 45 min, clearing a swimmer back to 1 kid should NOT undo their
    // 45-min choice — all three lengths are valid at 1 kid.
    await renderCalendar();

    const alexChip = screen.getByRole("button", { name: /Alex Smith/i });
    const beaChip = screen.getByRole("button", { name: /Bea Smith/i });

    // Tap each chip in its own act so React flushes state between
    // clicks and the second handler sees the first click's effect.
    await act(async () => {
      fireEvent.click(alexChip);
    });
    await act(async () => {
      fireEvent.click(beaChip);
    });
    await waitFor(() => expect(lastFetchRangeDuration()).toBe(45));

    const fetchCountAfterAutoSwitch = mockFetchRange.mock.calls.length;

    // Now drop Bea — count goes back to 1. The handler should NOT
    // re-fire handleDurationChange (45 is still allowed for 1 kid).
    await act(async () => {
      fireEvent.click(beaChip);
    });

    // No new refetch was triggered by the swimmer-count drop, and any
    // later refetch that does fire keeps the auto-switched 45.
    expect(mockFetchRange.mock.calls.length).toBe(fetchCountAfterAutoSwitch);
    expect(lastFetchRangeDuration()).toBe(45);
  });
});
