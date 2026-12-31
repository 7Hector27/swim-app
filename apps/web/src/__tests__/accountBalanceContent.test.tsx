import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

// Mock the server actions so the render doesn't try to reach the DB.
// Checkout + history actions are not exercised in these tests — they
// run in integration against the real API. Formatters + rendering are
// what we assert here.
vi.mock("@/content/AccountBalanceContent/actions", () => ({
  startPackageCheckoutAction: vi.fn(),
  startLessonTopupAction: vi.fn(),
  fetchHistoryAction: vi.fn(),
  refreshBalanceAction: vi.fn().mockResolvedValue(null),
}));

// Topup banner calls router.replace to scrub ?topup=success from the
// URL on mount. The App Router isn't mounted in a bare render, so stub
// the navigation hooks for this test file.
const { routerReplaceSpy, router } = vi.hoisted(() => {
  const routerReplaceSpy = vi.fn();
  // One object, like the real router: effects depend on it.
  return {
    routerReplaceSpy,
    router: { replace: routerReplaceSpy, push: vi.fn(), refresh: vi.fn() },
  };
});
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname: () => "/account/balance",
  useSearchParams: () => new URLSearchParams(),
}));

// Pin prefers-reduced-motion to `matches: true` for this test file so
// the balance card's useCountUp jumps straight to the target value on
// mount instead of animating from 0 across multiple rAF ticks. The
// animation itself is tested at the visual level; these specs assert
// content + branching copy.
beforeAll(() => {
  window.matchMedia = (query: string) => ({
    matches: query.includes("prefers-reduced-motion"),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;
});

import { refreshBalanceAction } from "@/content/AccountBalanceContent/actions";
import AccountBalanceContent from "@/content/AccountBalanceContent/AccountBalanceContent";

beforeEach(() => {
  vi.clearAllMocks();
});

const emptyHistory = { entries: [], nextCursor: null };

describe("AccountBalanceContent — balance card", () => {
  it("renders the balance in dollars with the approximate hours line", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 24_000, approximatePrivateHours: 2, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    expect(screen.getByText("$240.00")).toBeInTheDocument();
    expect(screen.getByText("About 2 hours of one-on-one lessons")).toBeInTheDocument();
  });

  it("says the balance couldn't load instead of showing $0.00 or offering a purchase", () => {
    render(
      <AccountBalanceContent
        balance={null}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    expect(screen.getByText("Balance unavailable")).toBeInTheDocument();
    expect(screen.getByText("We couldn't load your balance.")).toBeInTheDocument();
    expect(screen.queryByText("$0.00")).toBeNull();
    expect(screen.queryByTestId("buy-lessons-submit")).toBeNull();
    expect(screen.queryByTestId("package-buy-cannonball")).toBeNull();
  });
});

// Hours line threshold: below the cheapest private lesson ($60 = 30
// min × 1 swimmer) we drop the "About N hours" line in favor of an
// actionable sentence. The hours figure always rounds DOWN (the API's
// approximatePrivateHours already floors to the nearest half-hour),
// so a balance that could cover 0.5 hours exactly shows 0.5, and a
// balance a cent short shows the "not quite enough" copy.
describe("AccountBalanceContent — hours line threshold", () => {
  it("at $45 (below one 30-minute lesson) shows the 'not quite enough' copy, not an hours estimate", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 4_500, approximatePrivateHours: 0, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    expect(screen.getByText("$45.00")).toBeInTheDocument();
    expect(
      screen.getByText("Not quite enough for a 30-minute lesson"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/of one-on-one lessons/)).toBeNull();
  });

  it("at $60 (exactly one 30-minute lesson) shows enough for one more lesson", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 6_000, approximatePrivateHours: 0.5, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    // $60.00 appears both in the balance card and in the default
    // buy-lessons total (one 30-min × 1 swimmer lesson), so assert
    // via the balance card's hours-line testid.
    expect(screen.getByTestId("balance-coverage-line")).toHaveTextContent(
      "Enough for 1 more 30-minute lesson",
    );
  });

  it("at $130 (one 60-minute lesson plus change) shows about 1 hour, floored", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 13_000, approximatePrivateHours: 1, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    expect(screen.getByText("$130.00")).toBeInTheDocument();
    expect(screen.getByTestId("balance-coverage-line")).toHaveTextContent(
      "About 1 hour of one-on-one lessons",
    );
  });
});

// The "See what this covers" expandable uses a pill radiogroup for
// group size and filters the length list by LENGTHS_ALLOWED_BY_GROUP.
// Picking a group of 2+ hides 30 min and shows a footnote explaining
// why; 3+ falls back to the "Groups of 3 book 60-minute lessons." copy.
describe("AccountBalanceContent — coverage expandable", () => {
  it("opens with the pill group, and selecting 2 kids filters out 30 min with a footnote", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 66_000, approximatePrivateHours: 5.5, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    const toggle = screen.getByTestId("coverage-grid-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    // Default group 1 shows all three lengths and no footnote.
    expect(screen.getByTestId("coverage-grid-cell-1-30")).toBeInTheDocument();
    expect(screen.getByTestId("coverage-grid-cell-1-45")).toBeInTheDocument();
    expect(screen.getByTestId("coverage-grid-cell-1-60")).toBeInTheDocument();
    expect(screen.queryByTestId("coverage-grid-footnote")).toBeNull();

    // Switch to 2 kids via the pill radiogroup.
    fireEvent.click(screen.getByTestId("coverage-grid-group-pill-2"));
    expect(screen.queryByTestId("coverage-grid-cell-2-30")).toBeNull();
    expect(screen.getByTestId("coverage-grid-cell-2-45")).toBeInTheDocument();
    expect(screen.getByTestId("coverage-grid-cell-2-60")).toBeInTheDocument();
    expect(screen.getByTestId("coverage-grid-footnote").textContent).toBe(
      "30-minute lessons are for 1 swimmer.",
    );

    // Switch to 3 kids: only 60 min remains; footnote changes copy.
    fireEvent.click(screen.getByTestId("coverage-grid-group-pill-3"));
    expect(screen.queryByTestId("coverage-grid-cell-3-30")).toBeNull();
    expect(screen.queryByTestId("coverage-grid-cell-3-45")).toBeNull();
    expect(screen.getByTestId("coverage-grid-cell-3-60")).toBeInTheDocument();
    expect(screen.getByTestId("coverage-grid-footnote").textContent).toBe(
      "Groups of 3 book 60-minute lessons.",
    );
  });

  it("gates the 4-kid pill on allowFourKidLessons", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 66_000, approximatePrivateHours: 5.5, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    fireEvent.click(screen.getByTestId("coverage-grid-toggle"));
    expect(screen.queryByTestId("coverage-grid-group-pill-4")).toBeNull();
  });

  it("shows the 4-kid pill when allowFourKidLessons is on", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 66_000, approximatePrivateHours: 5.5, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: true }}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    fireEvent.click(screen.getByTestId("coverage-grid-toggle"));
    expect(screen.getByTestId("coverage-grid-group-pill-4")).toBeInTheDocument();
  });
});

describe("AccountBalanceContent — history signs", () => {
  it("renders a package_purchase row with a + prefix (money arriving)", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 10_800, approximatePrivateHours: 1, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={{
          entries: [
            {
              id: "e1",
              entryType: "package_purchase",
              amountCents: 10_800,
              runningBalanceCents: 10_800,
              createdAt: "2026-11-09T18:00:00+00:00",
              displayType: "Package purchased",
              lessonId: null,
              lessonStartsAt: null,
              lessonDurationMinutes: null,
              lessonType: null,
              lessonSwimmerCount: null,
              lessonSwimmerNames: null,
              lessonLocationName: null,
              packageTier: null,
              cardLast4: null,
              reason: null,
            },
          ],
          nextCursor: null,
        }}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    // The row label survives, and the amount renders as +$108.00 — not
    // -$108.00 (regression guard for the sign of balance entries). The
    // shared BalanceHistoryRow renders both the phone-inline and the
    // tablet-column amount, so matching nodes come back as a pair.
    expect(screen.getByText("Added funds")).toBeInTheDocument();
    expect(screen.getAllByText("+$108.00").length).toBeGreaterThan(0);
    expect(screen.queryAllByText(/-\$108\.00/)).toHaveLength(0);
  });

  it("renders a lesson_charge with a minus prefix (money leaving)", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 0, approximatePrivateHours: 0, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={{
          entries: [
            {
              id: "e2",
              entryType: "lesson_charge",
              amountCents: -6_000,
              runningBalanceCents: 0,
              createdAt: "2026-11-09T18:00:00+00:00",
              displayType: "Lesson",
              lessonId: null,
              lessonStartsAt: null,
              lessonDurationMinutes: null,
              lessonType: null,
              lessonSwimmerCount: null,
              lessonSwimmerNames: null,
              lessonLocationName: null,
              packageTier: null,
              cardLast4: null,
              reason: null,
            },
          ],
          nextCursor: null,
        }}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    // Shared history row uses a true U+2212 minus and renders the
    // amount in both the phone-inline and tablet-column slots.
    expect(screen.getAllByText("Lesson").length).toBeGreaterThan(0);
    expect(screen.getAllByText("\u2212$60.00").length).toBeGreaterThan(0);
  });

  it("renders a refund_to_balance with a + prefix", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 6_000, approximatePrivateHours: 0.5, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={{
          entries: [
            {
              id: "e3",
              entryType: "refund_to_balance",
              amountCents: 6_000,
              runningBalanceCents: 6_000,
              createdAt: "2026-11-09T18:00:00+00:00",
              displayType: "Refund",
              lessonId: null,
              lessonStartsAt: null,
              lessonDurationMinutes: null,
              lessonType: null,
              lessonSwimmerCount: null,
              lessonSwimmerNames: null,
              lessonLocationName: null,
              packageTier: null,
              cardLast4: null,
              reason: null,
            },
          ],
          nextCursor: null,
        }}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    expect(screen.getAllByText("Refund").length).toBeGreaterThan(0);
    expect(screen.getAllByText("+$60.00").length).toBeGreaterThan(0);
  });

  it("shows the empty-state copy when there are no entries", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 0, approximatePrivateHours: 0, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    expect(screen.getByText(/nothing yet/i)).toBeInTheDocument();
  });
});

describe("AccountBalanceContent — topup result banner", () => {
  it("shows the success banner when topupState is 'success'", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 10_800, approximatePrivateHours: 1, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={emptyHistory}
        topupState="success"
        resumeBookingReturnTo={null}
      />,
    );
    expect(screen.getByText("Thanks for your payment.")).toBeInTheDocument();
  });

  it.each(["success", "cancelled"] as const)(
    "keeps the %s banner after the address loses ?topup and the page re-renders",
    (topupState) => {
      const props = {
        balance: { balanceCents: 10_800, approximatePrivateHours: 1, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false } as const,
        initialHistory: emptyHistory,
        resumeBookingReturnTo: null,
      };
      const { rerender } = render(<AccountBalanceContent {...props} topupState={topupState} />);
      rerender(<AccountBalanceContent {...props} topupState={null} />);
      expect(
        screen.getByText(topupState === "success" ? "Thanks for your payment." : "Checkout cancelled."),
      ).toBeInTheDocument();
    },
  );

  it("doesn't claim the credit arrived when the page first loaded without a balance", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      vi.mocked(refreshBalanceAction).mockResolvedValue({ balanceCents: 12_000, approximatePrivateHours: 1, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false });
      render(<AccountBalanceContent balance={null} initialHistory={emptyHistory} resumeBookingReturnTo={null} topupState="success" />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_100);
      });
      expect(screen.getByText("$120.00")).toBeInTheDocument();
      expect(screen.queryByText("Your new credit is on your balance.")).toBeNull();
    } finally {
      vi.mocked(refreshBalanceAction).mockReset();
      vi.useRealTimers();
    }
  });

  it("keeps checking for the new balance, then says it arrived", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      const balance = { balanceCents: 10_800, approximatePrivateHours: 1, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false } as const;
      vi.mocked(refreshBalanceAction).mockResolvedValue({ ...balance, balanceCents: 16_800 });
      const props = { balance, initialHistory: emptyHistory, resumeBookingReturnTo: null };
      const { rerender } = render(<AccountBalanceContent {...props} topupState="success" />);
      rerender(<AccountBalanceContent {...props} topupState={null} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2_100);
      });
      expect(refreshBalanceAction).toHaveBeenCalled();
      expect(screen.getByText("Your new credit is on your balance.")).toBeInTheDocument();
    } finally {
      vi.mocked(refreshBalanceAction).mockReset();
      vi.useRealTimers();
    }
  });

  it("shows the cancelled banner when topupState is 'cancelled'", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 0, approximatePrivateHours: 0, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={emptyHistory}
        topupState="cancelled"
        resumeBookingReturnTo={null}
      />,
    );
    expect(screen.getByText(/checkout cancelled/i)).toBeInTheDocument();
    expect(screen.getByText(/your balance is unchanged/i)).toBeInTheDocument();
  });

  it("scrubs ?topup from the URL on mount via router.replace", () => {
    routerReplaceSpy.mockClear();
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 10_800, approximatePrivateHours: 1, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={emptyHistory}
        topupState="success"
        resumeBookingReturnTo={null}
      />,
    );
    expect(routerReplaceSpy).toHaveBeenCalled();
  });

  it("hides the success banner immediately when the user clicks the close button (reduced motion)", async () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 10_800, approximatePrivateHours: 1, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={emptyHistory}
        topupState="success"
        resumeBookingReturnTo={null}
      />,
    );
    expect(screen.getByTestId("topup-success-banner")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByTestId("topup-banner-close"));
    });
    expect(screen.queryByTestId("topup-success-banner")).toBeNull();
  });
});

describe("AccountBalanceContent — package group lock (ADR 043)", () => {
  it("renders the two package tiles at the household's effective group only — no swimmer-count radiogroup", () => {
    render(
      <AccountBalanceContent
        balance={{
          balanceCents: 0,
          approximatePrivateHours: 0,
          effectiveUsualGroupSize: 2,
          alwaysChargeOneKidRate: false,
          allowFourKidLessons: false,
        }}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    // The package cards used to carry their own swimmer-count picker.
    // ADR 043 locks packages to the family's effectiveUsualGroupSize,
    // so the picker is gone; each tile labels its group inline instead.
    expect(
      screen.queryAllByRole("radiogroup", { name: /Swimmer count for/i }),
    ).toHaveLength(0);
    expect(screen.getByRole("heading", { name: /^Cannonball$/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Deep End$/ })).toBeInTheDocument();
    expect(screen.getAllByText(/2-kid/i).length).toBeGreaterThan(0);
  });

  it("flags the bigger-discount package as BEST VALUE", () => {
    render(
      <AccountBalanceContent
        balance={{
          balanceCents: 0,
          approximatePrivateHours: 0,
          effectiveUsualGroupSize: 1,
          alwaysChargeOneKidRate: false,
          allowFourKidLessons: false,
        }}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    // Deep End (20% off) is the bigger discount, so it carries the flag;
    // Cannonball (10% off) does not.
    expect(
      screen.getByTestId("package-card-deep_end").getAttribute("data-best-value"),
    ).toBe("true");
    expect(
      screen.getByTestId("package-card-cannonball").getAttribute("data-best-value"),
    ).toBeNull();
    expect(screen.getByTestId("package-best-value-flag")).toBeInTheDocument();
    expect(screen.getAllByTestId("package-best-value-flag")).toHaveLength(1);
  });

  it("renders the Payments & Refund Policy line exactly once under the two packages", () => {
    render(
      <AccountBalanceContent
        balance={{
          balanceCents: 0,
          approximatePrivateHours: 0,
          effectiveUsualGroupSize: 1,
          alwaysChargeOneKidRate: false,
          allowFourKidLessons: false,
        }}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    expect(screen.getAllByTestId("packages-refund-policy")).toHaveLength(1);
  });
});

describe("AccountBalanceContent — recent activity preview", () => {
  function makeEntry(index: number) {
    return {
      id: `entry-${index}`,
      entryType: "coach_adjustment" as const,
      amountCents: 100,
      runningBalanceCents: (index + 1) * 100,
      // Every entry on its own LA day so each row becomes its own
      // DayGroup and we can count rows without worrying about grouping.
      createdAt: `2026-11-${String(30 - (index % 30)).padStart(2, "0")}T18:00:00+00:00`,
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
      reason: `Entry ${index}`,
    };
  }

  it("caps the preview at 5 rows and shows the 'View all transactions' link when more exist", () => {
    const entries = Array.from({ length: 7 }, (_, index) => makeEntry(index));
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 10_000, approximatePrivateHours: 0.5, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={{ entries, nextCursor: null }}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    // First 5 rows render; the 6th and 7th do not.
    expect(screen.getAllByTestId("balance-history-row").length).toBe(5);
    const link = screen.getByTestId("view-all-transactions");
    expect(link.getAttribute("href")).toBe("/account/balance/history");
  });
});

describe("AccountBalanceContent — resume-booking banner", () => {
  it("shows the resume-aware status copy when resumeBookingReturnTo is set", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 0, approximatePrivateHours: 0, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo="/dashboard/book?resume=1"
      />,
    );
    expect(screen.getByText(/add credit, then finish your booking/i)).toBeInTheDocument();
    expect(
      screen.getByText(/after checkout we.ll bring you back to your pending lesson/i),
    ).toBeInTheDocument();
  });

  it("does not render the resume banner when resumeBookingReturnTo is null", () => {
    render(
      <AccountBalanceContent
        balance={{ balanceCents: 0, approximatePrivateHours: 0, effectiveUsualGroupSize: 1, alwaysChargeOneKidRate: false, allowFourKidLessons: false }}
        initialHistory={emptyHistory}
        topupState={null}
        resumeBookingReturnTo={null}
      />,
    );
    expect(screen.queryByText(/add credit, then finish your booking/i)).not.toBeInTheDocument();
  });
});
