import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ParentSwimmer } from "@swim-app/shared";

const { mockFetchRange, mockFirstAvailable, mockPreview, mockBalance, mockTopup } = vi.hoisted(
  () => ({
    mockFetchRange: vi.fn(),
    mockFirstAvailable: vi.fn(),
    mockPreview: vi.fn(),
    mockBalance: vi.fn(),
    mockTopup: vi.fn(),
  }),
);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("../content/BookCalendarContent/actions", () => ({
  fetchRangeAction: mockFetchRange,
  fetchMonthRangeAction: vi.fn(),
  findFirstAvailableDayAction: mockFirstAvailable,
  findFirstOpenWeekdayAction: vi.fn(),
  fetchBalanceForBookPageAction: mockBalance,
  createBookingAction: vi.fn(),
  previewBatchAction: mockPreview,
  submitBatchAction: vi.fn(),
}));
vi.mock("@/content/AccountBalanceContent/actions", () => ({
  startBatchShortfallCheckoutAction: mockTopup,
  startBookingShortfallTopupAction: vi.fn(),
}));

import BookCalendarContent from "../content/BookCalendarContent";
import { stashPendingBooking } from "../content/BookCalendarContent/InsufficientBalanceModal";

const POOL_ID = "33333333-3333-3333-3333-333333333333";
const OTHER_POOL_ID = "44444444-4444-4444-4444-444444444444";

function swimmer(id: string, firstName: string, birthDate: string): ParentSwimmer {
  return { id, firstName, lastName: "Rivera", birthDate } as ParentSwimmer;
}

const DIEGO = swimmer("22222222-2222-2222-2222-222222222221", "Diego", "2015-06-01");
const LUCIA = swimmer("22222222-2222-2222-2222-222222222222", "Lucia", "2018-06-01");
const MATEO = swimmer("22222222-2222-2222-2222-222222222223", "Mateo", "2023-09-01");

const FIRST_START = "2026-11-02T23:00:00.000Z";
const SECOND_START = "2026-11-04T23:00:00.000Z";

function openDay(date: string, startsAt: string) {
  return {
    date,
    dayState: "open" as const,
    openCount: 1,
    totalCount: 1,
    teachingWindows: [{ start: "15:00", end: "17:00" }],
    slots: [{ startsAt, state: "available" as const }],
  };
}

const WEEK = {
  view: "week" as const,
  bookingMinAdvanceHours: 16,
  needsApproval: false,
  maxDailyLessonMinutes: 240,
  bookingMaxAdvanceWeeks: 10,
  days: [openDay("2026-11-02", FIRST_START), openDay("2026-11-04", SECOND_START)],
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T18:00:00.000Z"));
  vi.clearAllMocks();
  window.sessionStorage.clear();
  window.history.replaceState(null, "", "/dashboard/book");
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
  Element.prototype.scrollIntoView = vi.fn();
  mockFirstAvailable.mockResolvedValue({ firstAvailableDate: "2026-11-02", weekData: WEEK });
  mockFetchRange.mockResolvedValue(WEEK);
  mockPreview.mockResolvedValue({ kind: "ok", data: { needsApproval: false, picks: [] } });
});

afterEach(() => {
  vi.useRealTimers();
});

async function renderPage(
  overrides: Partial<Parameters<typeof BookCalendarContent>[0]> = {},
): Promise<void> {
  render(
    <BookCalendarContent
      householdId="11111111-1111-1111-1111-111111111111"
      locations={[
        { id: POOL_ID, name: "Swallows Pool", isHomePool: false },
        { id: OTHER_POOL_ID, name: "Heritage Pool", isHomePool: false },
      ]}
      swimmers={[DIEGO, LUCIA, MATEO]}
      isViewer={false}
      balanceCents={100_000}
      allowFourKidLessons={false}
      initialSwimmerId={DIEGO.id}
      {...overrides}
    />,
  );
  await screen.findAllByRole("button", { name: /3:00 PM/i });
}

async function pickTwoDates(): Promise<void> {
  fireEvent.click(screen.getByTestId("mode-multiple"));
  fireEvent.click(screen.getAllByRole("button", { name: /^3:00 PM$/i })[0]!);
  fireEvent.click(document.querySelector('[data-date="2026-11-04"]')!);
  fireEvent.click(screen.getAllByRole("button", { name: /^3:00 PM$/i })[0]!);
  expect(screen.getAllByTestId("dates-list-remove")).toHaveLength(2);
}

function lastPreviewPicks() {
  return mockPreview.mock.calls.at(-1)?.[0].picks;
}

describe("changing the setup after picking dates", () => {
  it("applies a new length and swimmer to every picked date", async () => {
    await renderPage();
    await pickTwoDates();
    fireEvent.click(document.querySelector('[data-length="60"]')!);
    await screen.findAllByRole("button", { name: /^3:00 PM$/i });
    fireEvent.click(screen.getByRole("button", { name: "Lucia Rivera" }));

    await waitFor(() => {
      expect(lastPreviewPicks()).toEqual([
        { startsAt: FIRST_START, durationMinutes: 60, swimmerIds: [DIEGO.id, LUCIA.id] },
        { startsAt: SECOND_START, durationMinutes: 60, swimmerIds: [DIEGO.id, LUCIA.id] },
      ]);
    });
  });

  it("keeps a length tapped while times are still loading, and ignores the late answer", async () => {
    await renderPage();
    let answerLate: (week: typeof WEEK) => void = () => {};
    mockFetchRange.mockReturnValueOnce(
      new Promise((resolve) => {
        answerLate = resolve;
      }),
    );
    fireEvent.click(document.querySelector('[data-length="45"]')!);
    fireEvent.click(document.querySelector('[data-length="60"]')!);
    expect(document.querySelector('[data-length="60"]')).toHaveAttribute("aria-pressed", "true");

    await waitFor(() =>
      expect(mockFetchRange).toHaveBeenLastCalledWith(
        expect.objectContaining({ durationMinutes: 60 }),
      ),
    );
    await act(async () => {
      answerLate({ ...WEEK, days: [] });
    });
    expect((await screen.findAllByRole("button", { name: /^3:00 PM$/i })).length).toBeGreaterThan(0);
  });

  it("flags a picked date that no longer fits", async () => {
    mockPreview.mockResolvedValue({
      kind: "ok",
      data: {
        needsApproval: false,
        picks: [
          { index: 0, startsAt: FIRST_START, durationMinutes: 30, swimmerIds: [DIEGO.id], state: "available" },
          { index: 1, startsAt: SECOND_START, durationMinutes: 30, swimmerIds: [DIEGO.id], state: "unavailable" },
        ],
      },
    });
    await renderPage();
    await pickTwoDates();
    expect(await screen.findAllByTestId("dates-list-flag")).toHaveLength(1);
  });

  it("asks before switching pools, then clears the dates", async () => {
    await renderPage();
    await pickTwoDates();
    fireEvent.click(screen.getByTestId("pool-row-change"));
    fireEvent.click(screen.getByRole("option", { name: /Heritage Pool/ }));

    const dialog = screen.getByRole("dialog", { name: "Switch pools?" });
    expect(screen.getByTestId("pool-row-selected")).toHaveTextContent("Swallows Pool");
    fireEvent.click(within(dialog).getByRole("button", { name: "Switch and clear" }));
    await waitFor(() => {
      expect(screen.getByTestId("pool-row-selected")).toHaveTextContent("Heritage Pool");
    });
    expect(screen.queryByTestId("dates-list-remove")).toBeNull();
  });
});

describe("prices", () => {
  it("shows the one-kid rate for a group", async () => {
    await renderPage({ alwaysChargeOneKidRate: true });
    fireEvent.click(screen.getByRole("button", { name: "Lucia Rivera" }));
    await waitFor(() => {
      expect(document.querySelector('[data-length="60"]')).toHaveTextContent("$120");
    });
  });

  it("asks for exactly what several lessons are short by", async () => {
    mockTopup.mockResolvedValue({ kind: "error", message: "No." });
    await renderPage({ balanceCents: 5_000 });
    await pickTwoDates();
    fireEvent.click(screen.getByTestId("confirm-single"));
    const addCredit = await screen.findByTestId("review-add-credit");
    expect(addCredit).toHaveTextContent("$70");
    await act(async () => {
      fireEvent.click(addCredit);
    });
    expect(mockTopup).toHaveBeenCalledWith(
      [{ durationMinutes: 30, swimmerCount: 1, quantity: 2 }],
      "/dashboard/book?resume=1",
    );
  });
});

describe("who can be booked together", () => {
  it("moves a 3-year-old to 30 minutes and says why", async () => {
    await renderPage();
    fireEvent.click(document.querySelector('[data-length="60"]')!);
    await screen.findAllByRole("button", { name: /3:00 PM/i });
    fireEvent.click(screen.getByRole("button", { name: "Mateo Rivera" }));
    await screen.findAllByRole("button", { name: /3:00 PM/i });
    fireEvent.click(screen.getByRole("button", { name: "Diego Rivera" }));

    expect(await screen.findByTestId("short-lesson-note")).toHaveTextContent(
      "Mateo is 3 or under, so lessons are 30 minutes.",
    );
    await waitFor(() => {
      expect(document.querySelector('[data-length="30"]')).toHaveAttribute("aria-pressed", "true");
    });
    expect(document.querySelector('[data-length="60"]')).toBeDisabled();
  });

  it("turns Confirm off for a 3-year-old with a sibling", async () => {
    await renderPage();
    fireEvent.click(screen.getAllByRole("button", { name: /^3:00 PM$/i })[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Mateo Rivera" }));
    expect(await screen.findByTestId("booking-block")).toHaveTextContent(/contact Coach Jason/i);
    expect(screen.getByTestId("confirm-single")).toBeDisabled();
  });
});

describe("back from Stripe", () => {
  it("says a payment was cancelled even with nothing saved", async () => {
    window.history.replaceState(null, "", "/dashboard/book?resume=1&topup=cancelled");
    await renderPage();
    expect(screen.getByTestId("credit-return-notice")).toHaveTextContent("Payment cancelled");
  });

  it("waits for the credit instead of asking for money again", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-10-20T18:00:00.000Z"));
    window.history.replaceState(null, "", "/dashboard/book?resume=1&topup=success");
    stashPendingBooking({
      mode: "multiple",
      stashedAt: new Date().toISOString(),
      balanceBeforeCents: 0,
      locationId: POOL_ID,
      picks: [{ startsAt: FIRST_START, durationMinutes: 30, swimmerIds: [DIEGO.id] }],
    });
    mockPreview.mockResolvedValue({
      kind: "ok",
      data: {
        needsApproval: false,
        picks: [
          { index: 0, startsAt: FIRST_START, durationMinutes: 30, swimmerIds: [DIEGO.id], state: "available" },
        ],
      },
    });
    mockBalance.mockResolvedValue(6_000);
    await renderPage({ balanceCents: 0 });

    const sheet = screen.getByTestId("review-sheet");
    expect(sheet).toHaveTextContent("Your credit is on its way");
    expect(screen.queryByTestId("review-add-credit")).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_500);
    });
    await waitFor(() => expect(screen.getByTestId("review-book")).toBeEnabled());
    expect(screen.getAllByTestId("credit-return-notice")[0]).toHaveTextContent(
      "Your balance is $60",
    );
  });

  it("offers to add credit again once a second check still finds none", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-10-20T18:00:00.000Z"));
    window.history.replaceState(null, "", "/dashboard/book?resume=1&topup=success");
    stashPendingBooking({
      mode: "multiple",
      stashedAt: new Date().toISOString(),
      balanceBeforeCents: 5_000,
      locationId: POOL_ID,
      picks: [{ startsAt: FIRST_START, durationMinutes: 30, swimmerIds: [DIEGO.id] }],
    });
    mockBalance.mockResolvedValue(0);
    await renderPage({ balanceCents: 5_000 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40_000);
    });
    expect(screen.queryByTestId("review-add-credit")).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: "Check again", hidden: true })[0]!);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40_000);
    });
    expect(screen.getAllByTestId("credit-return-notice")[0]).toHaveTextContent(
      "contact Coach Jason before paying again",
    );
    expect(await screen.findByTestId("review-add-credit")).toBeInTheDocument();
  });
});
