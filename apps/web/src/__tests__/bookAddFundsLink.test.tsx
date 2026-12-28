// Book calendar bottom bar — primary button label swap.
//
// When the parent's balance is short against the current picks' total,
// the Book calendar's primary bottom-bar button (Confirm / Book / Start
// recurring) relabels itself to "Add funds to book" across all three
// modes (Single / Multiple / Recurring). The click behavior itself is
// not under test here — these tests verify only the label swap and the
// inverse (button stays as its mode-specific label when the balance is
// plenty). The ADR 036 Phase 8 Part B Stop 3 piece 4 "stash picks then
// redirect to /account/balance?resume=book" flow was removed when the
// bottom-bar relabel replaced the separate Add funds link; the handler
// (`handleAddFundsFromBottomBar`) and the `onAddFunds` prop were
// deleted along with it.

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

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
  Object.defineProperty(window, "location", {
    writable: true,
    value: { href: "" } as Location,
  });
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const { mockFetchRange, mockFirstAvail, mockPreview, mockSubmit, mockCreateBooking, mockTopup } =
  vi.hoisted(() => ({
    mockFetchRange: vi.fn(),
    mockFirstAvail: vi.fn(),
    mockPreview: vi.fn(),
    mockSubmit: vi.fn(),
    mockCreateBooking: vi.fn(),
    mockTopup: vi.fn(),
  }));

vi.mock("../content/BookCalendarContent/actions", () => ({
  fetchRangeAction: mockFetchRange,
  fetchMonthRangeAction: vi.fn(),
  findFirstAvailableDayAction: mockFirstAvail,
  createBookingAction: mockCreateBooking,
  previewBatchAction: mockPreview,
  submitBatchAction: mockSubmit,
}));

vi.mock("@/content/AccountBalanceContent/actions", () => ({
  startBookingShortfallTopupAction: (...args: Parameters<typeof mockTopup>) => mockTopup(...args),
}));

import BookCalendarContent from "../content/BookCalendarContent";

const HOUSEHOLD_ID = "11111111-1111-1111-1111-111111111111";
const LOCATION_ID = "33333333-3333-3333-3333-333333333333";
const SWIMMER_ID = "22222222-2222-2222-2222-222222222222";

const swimmers: ParentSwimmer[] = [
  {
    id: SWIMMER_ID,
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

// Two open days so the Multi tests can pick slots on different dates —
// the v2 Multi UI replaces (not adds) when a second time is tapped on
// the same day.
const WEEK_DATA = {
  needsApproval: false,
  maxDailyLessonMinutes: 240,
  bookingMaxAdvanceWeeks: 52,
  days: [
    {
      date: "2026-11-02",
      dayState: "open" as const,
      openCount: 2,
      totalCount: 2,
      teachingWindows: [{ start: "15:00", end: "17:00" }],
      slots: [
        { startsAt: "2026-11-02T23:00:00.000Z", state: "available" as const },
        { startsAt: "2026-11-02T23:30:00.000Z", state: "available" as const },
      ],
    },
    {
      date: "2026-11-04",
      dayState: "open" as const,
      openCount: 1,
      totalCount: 1,
      teachingWindows: [{ start: "15:00", end: "17:00" }],
      slots: [
        { startsAt: "2026-11-04T23:00:00.000Z", state: "available" as const },
      ],
    },
  ],
};

async function renderCalendar(balanceCents: number | null) {
  mockFirstAvail.mockResolvedValue({ firstAvailableDate: "2026-11-02", weekData: WEEK_DATA });
  mockFetchRange.mockResolvedValue(WEEK_DATA);
  const utils = render(
    <BookCalendarContent
      householdId={HOUSEHOLD_ID}
      locations={locations}
      swimmers={swimmers}
      isViewer={false}
      balanceCents={balanceCents}
    />,
  );
  await screen.findAllByRole("button", { name: /3:00 PM/i }, { timeout: 5000 });
  return utils;
}

function firstSlotButton(timeLabel: RegExp): HTMLElement {
  return screen.getAllByRole("button", { name: timeLabel })[0]!;
}

describe("Book bottom bar — primary button swap when balance is short", () => {
  it("Single mode: primary button swaps to 'Add funds to book' when balance is short", async () => {
    // 1-swimmer / 30-min = $60. Balance $20 → short, button should relabel.
    await renderCalendar(2000);
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    await waitFor(() => {
      expect(screen.getByTestId("confirm-single")).toHaveTextContent(/add funds to book/i);
    });
  });

  it("Multiple mode: primary button swaps to 'Add funds to book' when total exceeds balance", async () => {
    // Two 30-min picks × $60 = $120. Balance $100 → short by $20.
    await renderCalendar(10_000);
    fireEvent.click(screen.getByTestId("mode-multiple"));
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    const secondDay = document.querySelector<HTMLElement>('[data-date="2026-11-04"]');
    if (secondDay !== null) fireEvent.click(secondDay);
    fireEvent.click(firstSlotButton(/^3:00 PM$/i));
    await waitFor(() => {
      expect(screen.getByTestId("confirm-single")).toHaveTextContent(/add funds to book/i);
    });
  });

  it("Single mode: primary button stays Confirm when balance is plenty", async () => {
    await renderCalendar(500_000);
    expect(screen.getByTestId("confirm-single")).toHaveTextContent(/confirm/i);
    expect(screen.getByTestId("confirm-single")).not.toHaveTextContent(/add funds/i);
  });
});
