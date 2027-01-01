// ADR 036 Phase 8 Part B Stop 3 piece 7:
//   - /account/balance shows a preview of the latest 5 transactions
//     with a "View all transactions" link, hidden when the household
//     has 5 or fewer entries total.
//   - /account/balance/history renders the full history, grouped by LA
//     day with filter chips (All / Lessons / Refunds / Adjustments),
//     the existing cursor-based "Load more", and empty states.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act, within } from "@testing-library/react";
import type { BalanceHistoryEntry, BalanceHistoryResponse } from "@swim-app/shared";

const { fetchHistoryMock } = vi.hoisted(() => ({
  fetchHistoryMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/account/balance",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/content/AccountBalanceContent/actions", () => ({
  startPackageCheckoutAction: vi.fn(),
  startLessonTopupAction: vi.fn(),
  refreshBalanceAction: vi.fn().mockResolvedValue(null),
  fetchHistoryAction: (...args: Parameters<typeof fetchHistoryMock>) =>
    fetchHistoryMock(...args),
}));

import AccountBalanceContent from "@/content/AccountBalanceContent/AccountBalanceContent";
import BalanceHistoryContent from "@/content/BalanceHistoryContent/BalanceHistoryContent";

function makeEntry(index: number): BalanceHistoryEntry {
  // Walk back from 2026-11-30 so the fixture stays in a single valid
  // calendar month even when the test renders 25+ rows.
  const day = 30 - (index % 30);
  return {
    id: `entry-${index}`,
    entryType: "coach_adjustment",
    amountCents: 100,
    runningBalanceCents: (index + 1) * 100,
    createdAt: `2026-11-${String(day).padStart(2, "0")}T18:00:00+00:00`,
    displayType: `Entry ${index}`,
    lessonId: null,
    lessonStartsAt: null,
    lessonDurationMinutes: null,
    lessonType: null,
    lessonSwimmerCount: null,
    lessonSwimmerNames: null,
    lessonLocationName: null,
    packageTier: null,
    cardLast4: null,
    // coach_adjustment rows surface the reason as a detail, so the per-
    // row text used by the assertions below rides on reason, not the
    // now-ignored displayType.
    reason: `Entry ${index}`,
  };
}

function makeLessonEntry(overrides: Partial<BalanceHistoryEntry> = {}): BalanceHistoryEntry {
  return {
    id: "lesson-1",
    entryType: "lesson_charge",
    amountCents: -6000,
    runningBalanceCents: 67000,
    createdAt: "2026-12-27T23:00:00+00:00",
    displayType: "Lesson",
    lessonId: "aaaa0000-0000-0000-0000-00000000aaaa",
    lessonStartsAt: "2027-01-02T01:00:00+00:00",
    lessonDurationMinutes: 30,
    lessonType: "private",
    lessonSwimmerCount: 1,
    lessonSwimmerNames: "Lily",
    lessonLocationName: "Carbajal Home Pool",
    packageTier: null,
    cardLast4: null,
    reason: null,
    ...overrides,
  };
}

function makeRefundEntry(overrides: Partial<BalanceHistoryEntry> = {}): BalanceHistoryEntry {
  return {
    id: "refund-1",
    entryType: "refund_to_balance",
    amountCents: 6000,
    runningBalanceCents: 100_000,
    createdAt: "2026-12-20T20:00:00+00:00",
    displayType: "Refund",
    lessonId: "aaaa0000-0000-0000-0000-00000000bbbb",
    lessonStartsAt: "2026-12-30T00:00:00+00:00",
    lessonDurationMinutes: 45,
    lessonType: "family",
    lessonSwimmerCount: 2,
    lessonSwimmerNames: "Lily, Timmy",
    lessonLocationName: "Carbajal Home Pool",
    packageTier: null,
    cardLast4: null,
    reason: null,
    ...overrides,
  };
}

function makeAdjustmentEntry(overrides: Partial<BalanceHistoryEntry> = {}): BalanceHistoryEntry {
  return {
    id: "adj-1",
    entryType: "coach_adjustment",
    amountCents: -100850,
    runningBalanceCents: 94_000,
    createdAt: "2026-12-20T18:00:00+00:00",
    displayType: "Adjustment",
    lessonId: null,
    lessonStartsAt: null,
    lessonDurationMinutes: null,
    lessonType: null,
    lessonSwimmerCount: null,
    lessonSwimmerNames: null,
    lessonLocationName: null,
    packageTier: null,
    cardLast4: null,
    reason: "Corrected a double charge.",
    ...overrides,
  };
}

function renderHistory(
  history: BalanceHistoryResponse | null,
  balanceCents: number | null = 67_000,
) {
  return render(
    <BalanceHistoryContent initial={history} balanceCents={balanceCents} />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AccountBalanceContent — history preview", () => {
  function renderWith(history: BalanceHistoryResponse | null) {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 10_000, approximatePrivateHours: 1, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={history}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
  }

  it("hides the 'View all transactions' link when the household has 5 or fewer entries", () => {
    renderWith({
      entries: [makeEntry(0), makeEntry(1), makeEntry(2)],
      nextCursor: null,
    });
    // All 3 render; no overflow link. coach_adjustment rows surface the
    // reason as the "Note from Coach Jason: …" subtitle.
    expect(screen.getByText(/Entry 0/)).toBeInTheDocument();
    expect(screen.getByText(/Entry 2/)).toBeInTheDocument();
    expect(screen.queryByTestId("view-all-transactions")).toBeNull();
  });

  it("hides the link at exactly 5 entries with no next cursor", () => {
    const entries = Array.from({ length: 5 }, (_, index) => makeEntry(index));
    renderWith({ entries, nextCursor: null });
    expect(screen.getByText(/Entry 4/)).toBeInTheDocument();
    expect(screen.queryByTestId("view-all-transactions")).toBeNull();
  });

  it("shows the link and caps to 5 rows when the first page exceeded 5 entries", () => {
    // First page returned 7 — the preview caps at 5 and the link appears.
    const entries = Array.from({ length: 7 }, (_, index) => makeEntry(index));
    renderWith({ entries, nextCursor: null });
    expect(screen.getByText(/Entry 4/)).toBeInTheDocument();
    expect(screen.queryByText(/Entry 5/)).toBeNull();
    const link = screen.getByTestId("view-all-transactions");
    expect(link.getAttribute("href")).toBe("/account/balance/history");
  });

  it("shows the link when the first page is full (5) but a next cursor exists", () => {
    const entries = Array.from({ length: 5 }, (_, index) => makeEntry(index));
    renderWith({ entries, nextCursor: "cursor-abc" });
    expect(screen.getByTestId("view-all-transactions")).toBeInTheDocument();
  });
});

describe("BalanceHistoryContent — hero", () => {
  it("shows the current balance and the heading when the balance load succeeded", () => {
    renderHistory({ entries: [makeEntry(0)], nextCursor: null }, 67_000);
    expect(
      screen.getByRole("heading", { level: 1, name: "Transaction history" }),
    ).toBeInTheDocument();
    expect(screen.getByText("CURRENT BALANCE")).toBeInTheDocument();
    expect(screen.getByText("$670.00")).toBeInTheDocument();
  });

  it("renders 'Balance unavailable' in the hero when the balance fetch failed", () => {
    renderHistory({ entries: [], nextCursor: null }, null);
    expect(screen.getByText("Balance unavailable")).toBeInTheDocument();
    expect(screen.queryByText("CURRENT BALANCE")).toBeNull();
  });
});

describe("BalanceHistoryContent — day grouping", () => {
  it("groups entries by LA-day with uppercase headings and one card per day", () => {
    renderHistory({
      entries: [
        makeLessonEntry({ id: "r1", createdAt: "2026-12-27T23:00:00+00:00" }),
        makeLessonEntry({
          id: "r2",
          createdAt: "2026-12-24T22:00:00+00:00",
          lessonSwimmerNames: "Timmy",
          amountCents: -9000,
          runningBalanceCents: 73_000,
        }),
        makeLessonEntry({
          id: "r3",
          // Same LA day as r2 — falls in the same group. 2026-12-24
          // 18:00 UTC = 2026-12-24 10:00 LA.
          createdAt: "2026-12-24T18:00:00+00:00",
          lessonSwimmerNames: "Timmy",
          amountCents: -6000,
          runningBalanceCents: 82_000,
        }),
      ],
      nextCursor: null,
    });
    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((element) => element.textContent)).toEqual([
      "SUN, DEC 27",
      "THU, DEC 24",
    ]);
    const list = screen.getByTestId("balance-history-list");
    const groups = within(list).getAllByRole("list");
    expect(groups).toHaveLength(2);
    expect(within(groups[0]!).getAllByRole("listitem")).toHaveLength(1);
    expect(within(groups[1]!).getAllByRole("listitem")).toHaveLength(2);
  });
});

describe("BalanceHistoryContent — row content", () => {
  it("renders a lesson row with title, inline details, signed amount, running balance, and a lesson link", () => {
    renderHistory({ entries: [makeLessonEntry()], nextCursor: null });
    expect(screen.getByText("Lesson \u00B7 Lily")).toBeInTheDocument();
    // Details come from the shared view; assert one representative piece.
    expect(
      screen.getByText(/Carbajal Home Pool/),
    ).toBeInTheDocument();
    // Real U+2212 minus on the signed amount. Both the phone-inline and
    // the tablet-column slot render it so testing-library sees two nodes.
    expect(screen.getAllByText("\u2212$60.00").length).toBeGreaterThan(0);
    // Lesson-charge rows link to the parent lesson detail page.
    const link = screen.getByTestId("balance-history-lesson-link");
    expect(link).toHaveAttribute(
      "href",
      "/dashboard/lessons/aaaa0000-0000-0000-0000-00000000aaaa",
    );
    // Row link's aria-label leads with the amount verb so SR users hear
    // "Lesson · Lily, charged $60.00" before the rest of the row text.
    expect(link).toHaveAttribute(
      "aria-label",
      expect.stringMatching(/Lesson .* Lily, charged \$60\.00\. Balance after \$670\.00\./),
    );
  });

  it("renders a refund row with the plus-signed amount and a lesson link", () => {
    renderHistory({ entries: [makeRefundEntry()], nextCursor: null });
    expect(screen.getByText("Refund \u00B7 Lily, Timmy")).toBeInTheDocument();
    // Signed amount renders in both the phone-inline slot and the
    // tablet-column slot — two matching nodes.
    expect(screen.getAllByText("+$60.00").length).toBeGreaterThan(0);
    const link = screen.getByTestId("balance-history-lesson-link");
    expect(link).toHaveAttribute(
      "href",
      "/dashboard/lessons/aaaa0000-0000-0000-0000-00000000bbbb",
    );
    expect(link).toHaveAttribute(
      "aria-label",
      expect.stringMatching(/Refund .* Lily, Timmy, credited \$60\.00\./),
    );
  });

  it("renders an adjustment row with the coach note in curly quotes and no lesson link", () => {
    renderHistory({ entries: [makeAdjustmentEntry()], nextCursor: null });
    expect(screen.getAllByText("Adjustment")[0]).toBeInTheDocument();
    expect(
      screen.getByText(
        /Note from Coach Jason:\s*\u201CCorrected a double charge\.\u201D/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("balance-history-lesson-link")).toBeNull();
  });

  it("renders an adjustment row without a note as just 'Adjustment'", () => {
    renderHistory(
      { entries: [makeAdjustmentEntry({ reason: null })], nextCursor: null },
    );
    expect(screen.getAllByText("Adjustment")[0]).toBeInTheDocument();
    expect(screen.queryByText(/Note from Coach Jason/)).toBeNull();
  });
});

describe("BalanceHistoryContent — filter chips", () => {
  function mixedEntries(): BalanceHistoryEntry[] {
    return [
      makeLessonEntry(),
      makeRefundEntry(),
      makeAdjustmentEntry(),
    ];
  }

  it("defaults to 'All' and shows every row", () => {
    renderHistory({ entries: mixedEntries(), nextCursor: null });
    expect(screen.getByRole("radio", { name: "All" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByText(/Lesson \u00B7 Lily/)).toBeInTheDocument();
    expect(screen.getByText(/Refund \u00B7 Lily, Timmy/)).toBeInTheDocument();
    expect(screen.getAllByText("Adjustment")[0]).toBeInTheDocument();
  });

  it("asks the server for the chosen filter, so rows that aren't loaded yet still show", async () => {
    fetchHistoryMock.mockResolvedValueOnce({
      ok: true,
      data: { entries: [makeAdjustmentEntry()], nextCursor: null },
    });
    renderHistory({ entries: [makeLessonEntry(), makeRefundEntry()], nextCursor: "row-2" });
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "Adjustments" }));
    });
    expect(fetchHistoryMock).toHaveBeenCalledWith("adjustments", null);
    expect(screen.getAllByText("Adjustment")[0]).toBeInTheDocument();
    expect(screen.queryByText(/Lesson \u00B7 Lily/)).toBeNull();
    expect(screen.queryByTestId("balance-history-load-more")).toBeNull();

    // Back to All: already loaded, so no second request.
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(screen.getByText(/Lesson \u00B7 Lily/)).toBeInTheDocument();
    expect(fetchHistoryMock).toHaveBeenCalledTimes(1);
  });

  it("offers a retry when a filter can't load", async () => {
    fetchHistoryMock.mockRejectedValueOnce(new Error("offline"));
    renderHistory({ entries: [makeLessonEntry()], nextCursor: null });
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "Refunds" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load your transactions.");
    fetchHistoryMock.mockResolvedValueOnce({
      ok: true,
      data: { entries: [makeRefundEntry()], nextCursor: null },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    expect(screen.getByText(/Refund \u00B7 Lily, Timmy/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("BalanceHistoryContent — empty states", () => {
  it("shows the overall empty state when the first page returned no rows", () => {
    renderHistory({ entries: [], nextCursor: null });
    expect(screen.getByText("No transactions yet.")).toBeInTheDocument();
    expect(
      screen.getByText(/Charges and refunds show up here\./),
    ).toBeInTheDocument();
    // No filter chips when there's nothing to filter.
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("doesn't claim there are no transactions when the first page failed to load", () => {
    render(<BalanceHistoryContent initial={null} balanceCents={null} />);
    expect(screen.queryByText("No transactions yet.")).toBeNull();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("shows a filtered empty state when the filter has no rows", async () => {
    fetchHistoryMock.mockResolvedValueOnce({ ok: true, data: { entries: [], nextCursor: null } });
    renderHistory({ entries: [makeLessonEntry()], nextCursor: null });
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "Refunds" }));
    });
    expect(screen.getByText("Nothing here yet.")).toBeInTheDocument();
  });
});

describe("BalanceHistoryContent — Load more", () => {
  it("renders the first page of entries and the Load more button when there's a next cursor", () => {
    const entries = Array.from({ length: 20 }, (_, index) => makeEntry(index));
    renderHistory({ entries, nextCursor: "cursor-page-2" });
    const list = screen.getByTestId("balance-history-list");
    // Each fixture entry falls on its own LA day, so the list has one
    // DayGroup per entry — 20 groups in total.
    expect(list.children.length).toBe(20);
    expect(screen.getByTestId("balance-history-load-more")).toBeInTheDocument();
  });

  it("hides Load more when the first page has no next cursor", () => {
    renderHistory({ entries: [makeEntry(0)], nextCursor: null });
    expect(screen.queryByTestId("balance-history-load-more")).toBeNull();
  });

  it("appends the next page into the existing day groups and preserves the server-sent runningBalanceCents", async () => {
    // Shape page 1 and page 2 so one entry on each falls on the same
    // LA day — appended rows should join the existing day group rather
    // than start a new one.
    const sharedDay = "2026-10-27T18:00:00+00:00";
    const page1 = [
      {
        ...makeEntry(0),
        id: "p1-a",
        createdAt: sharedDay,
      },
      {
        ...makeEntry(1),
        id: "p1-b",
        createdAt: "2026-10-26T18:00:00+00:00",
      },
    ];
    const page2 = [
      {
        ...makeEntry(2),
        id: "p2-a",
        // Same LA day as p1-a: this row must join the existing Dec-27
        // group on append, not spawn a new one.
        createdAt: sharedDay,
        runningBalanceCents: 2100,
      },
      {
        ...makeEntry(3),
        id: "p2-b",
        createdAt: "2026-10-20T18:00:00+00:00",
        runningBalanceCents: 2200,
      },
    ];
    fetchHistoryMock.mockResolvedValueOnce({
      ok: true,
      data: { entries: page2, nextCursor: null },
    });

    renderHistory({ entries: page1, nextCursor: "cursor-page-2" });
    await act(async () => {
      fireEvent.click(screen.getByTestId("balance-history-load-more"));
    });
    expect(fetchHistoryMock).toHaveBeenCalledWith("all", "cursor-page-2");

    const list = screen.getByTestId("balance-history-list");
    // Day groups: Oct 27 (p1-a + p2-a), Oct 26 (p1-b), Oct 20 (p2-b).
    expect(list.children.length).toBe(3);
    const firstGroupList = within(list.children[0] as HTMLElement).getByRole("list");
    expect(within(firstGroupList).getAllByRole("listitem")).toHaveLength(2);

    // Running balance on the appended page is the value the server sent,
    // never rebuilt from the previous page's total. The balance text
    // appears once in the phone-inline "Balance after $X" line and once
    // in the tablet-column "Balance $X" line.
    expect(screen.getAllByText(/\$21\.00/).length).toBeGreaterThan(0);
    expect(screen.queryByTestId("balance-history-load-more")).toBeNull();
  });

  it("doesn't load the same page twice when chips are switched mid-load", async () => {
    let finishLoading: (result: unknown) => void = () => undefined;
    fetchHistoryMock
      .mockReturnValueOnce(new Promise((resolve) => { finishLoading = resolve; }))
      .mockResolvedValueOnce({ ok: true, data: { entries: [], nextCursor: null } });
    renderHistory({ entries: [makeEntry(0)], nextCursor: "entry-0" });
    fireEvent.click(screen.getByTestId("balance-history-load-more"));
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "Lessons" }));
    });
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    fireEvent.click(screen.getByTestId("balance-history-load-more"));
    await act(async () => {
      finishLoading({ ok: true, data: { entries: [makeEntry(1)], nextCursor: null } });
    });
    expect(fetchHistoryMock).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText(/Entry 1/)).toHaveLength(1);
  });

  it("surfaces an error message when the next page can't load", async () => {
    const entries = Array.from({ length: 20 }, (_, index) => makeEntry(index));
    fetchHistoryMock.mockResolvedValueOnce({
      ok: false,
      message: "Couldn't load more. Try again.",
    });
    renderHistory({ entries, nextCursor: "cursor-page-2" });
    await act(async () => {
      fireEvent.click(screen.getByTestId("balance-history-load-more"));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/couldn't load more/i);
  });
});

describe("BalanceHistoryContent — older years and Link payments", () => {
  it("adds the year to a day from another year, and says when a payment used Link", () => {
    renderHistory({
      entries: [
        makeAdjustmentEntry({
          entryType: "card_topup",
          createdAt: "2020-12-27T20:00:00+00:00",
          reason: null,
          paidWithLink: true,
        }),
      ],
      nextCursor: null,
    });
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("SUN, DEC 27, 2020");
    expect(screen.getByText("Paid with Link")).toBeInTheDocument();
  });
});
