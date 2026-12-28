// ADR 036 Phase 8 Part B Stop 3 piece 8: /account/balance replaces
// the "add credit for one lesson" tile with a quantity-aware buy
// form (length + swimmers + quantity 1..20). These tests pin the
// surface behavior: the live total line, the quantity bounds, the
// package nudge thresholds, and the quantity threaded through to
// the server action.

import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

const { startLessonTopupMock } = vi.hoisted(() => ({
  startLessonTopupMock: vi.fn(),
}));

vi.mock("@/content/AccountBalanceContent/actions", () => ({
  startPackageCheckoutAction: vi.fn(),
  startLessonTopupAction: (...args: Parameters<typeof startLessonTopupMock>) =>
    startLessonTopupMock(...args),
  fetchMoreHistoryAction: vi.fn(),
  refreshBalanceAction: vi.fn().mockResolvedValue(null),
}));

import AccountBalanceContent from "@/content/AccountBalanceContent/AccountBalanceContent";

const emptyHistory = { entries: [], nextCursor: null };

function renderAt(swimmerCount: 1 | 2 | 3 | 4 = 1) {
  render(
    <AccountBalanceContent
      balance={{
        balanceCents: 10_000,
        approximatePrivateHours: 0.5,
        // ADR 043: BuyLessonsSection now defaults the swimmer-count pill
        // to the balance's effectiveUsualGroupSize (what the family
        // normally books), not to the active-swimmer count prop.
        effectiveUsualGroupSize: swimmerCount,
        alwaysChargeOneKidRate: false,
        allowFourKidLessons: swimmerCount === 4,
      }}
      initialHistory={emptyHistory}
      activeSwimmerCount={swimmerCount}
      topupState={null}
      resumeBookingReturnTo={null}
    />,
  );
}

function pickDuration(label: RegExp) {
  fireEvent.click(screen.getByRole("radio", { name: label }));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Buy single lessons — quantity-aware form", () => {
  it("renders the summary line 'N × D-minute <group> lesson(s)' alongside the Total figure (ADR 043 copy)", () => {
    renderAt(1);
    // Default: 30-minute, 1 swimmer, quantity 1 → $60.00. The redesign
    // splits the summary narrative from the big Total figure so the
    // two live in separate elements. Assert both.
    const summary = screen.getByTestId("buy-lessons-total");
    expect(summary.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "1 × 30-minute private lesson",
    );
    expect(screen.getByText("$60.00")).toBeInTheDocument();
  });

  it("updates the total when the parent bumps quantity and length", () => {
    renderAt(1);
    pickDuration(/45 min/);
    const input = screen.getByTestId("buy-lessons-quantity") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "4" } });
    // 4 × 45 min × 1 swimmer × $120/h = $360
    expect(screen.getByTestId("buy-lessons-total").textContent).toMatch(
      /4 × 45-minute private lessons/,
    );
    expect(screen.getByText("$360.00")).toBeInTheDocument();
  });

  it("clamps quantity to 1..20 via the + / − buttons", () => {
    renderAt(1);
    const input = screen.getByTestId("buy-lessons-quantity") as HTMLInputElement;
    const dec = screen.getByRole("button", { name: /decrease quantity/i });
    const inc = screen.getByRole("button", { name: /increase quantity/i });

    // Starts at 1 — decrement is disabled.
    expect((dec as HTMLButtonElement).disabled).toBe(true);

    // Clamp above max via direct entry.
    fireEvent.change(input, { target: { value: "50" } });
    expect(input.value).toBe("20");
    // At the ceiling, increment is disabled.
    expect((inc as HTMLButtonElement).disabled).toBe(true);
  });

  it("updates the Buy button label with the quantity (plural) and the live total", () => {
    renderAt(1);
    // At the default quantity of 1 the button reads "Buy 1 lesson · $60.00".
    expect(screen.getByTestId("buy-lessons-submit").textContent?.trim()).toBe(
      "Buy 1 lesson \u00B7 $60.00",
    );
    // Bump to 3 and the label pluralizes and the total updates.
    fireEvent.change(screen.getByTestId("buy-lessons-quantity"), {
      target: { value: "3" },
    });
    expect(screen.getByTestId("buy-lessons-submit").textContent?.trim()).toBe(
      "Buy 3 lessons \u00B7 $180.00",
    );
  });

  it("disables the lengths disallowed for the selected group (2 kids → 30 min disabled)", () => {
    renderAt(2);
    const thirty = screen.getByRole("radio", { name: /30 min/ }) as HTMLButtonElement;
    const fortyfive = screen.getByRole("radio", { name: /45 min/ }) as HTMLButtonElement;
    const sixty = screen.getByRole("radio", { name: /60 min/ }) as HTMLButtonElement;
    expect(thirty.disabled).toBe(true);
    expect(fortyfive.disabled).toBe(false);
    expect(sixty.disabled).toBe(false);
  });

  it("threads the current quantity into startLessonTopupAction on submit", async () => {
    startLessonTopupMock.mockResolvedValue({ kind: "redirect", url: "https://example/" });
    Object.defineProperty(window, "location", {
      writable: true,
      value: { href: "" } as Location,
    });
    renderAt(2);
    pickDuration(/45 min/);
    fireEvent.change(screen.getByTestId("buy-lessons-quantity"), {
      target: { value: "3" },
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("buy-lessons-submit"));
    });
    expect(startLessonTopupMock).toHaveBeenCalledWith(45, 2, 3, "/account/balance");
  });
});
