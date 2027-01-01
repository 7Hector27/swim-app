// SuccessContent is the post-batch-booking view inside the review sheet
// (multiple + recurring parent flows share this surface). These tests
// pin the three "Add to calendar" states: all confirmed, mixed with
// pending, and all pending. Single-mode booking uses BookingConfirmDialog
// — covered in bookingConfirmModal.test.tsx.

import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
  vi.clearAllMocks();
});

import ReviewSheet from "../content/BookCalendarContent/ReviewSheet";

const BASE_SUCCESS = {
  confirmedCount: 0,
  pendingCount: 0,
  calendarToken: null as string | null,
  lessons: [] as { startsAt: string; durationMinutes: 30 | 45 | 60; status: "approved" | "pending" }[],
};

function renderSheet(successOverride: Partial<typeof BASE_SUCCESS>) {
  const success = { ...BASE_SUCCESS, ...successOverride };
  return render(
    <ReviewSheet
      open
      mode="multiple"
      poolName="Sunset Pool"
      alwaysChargeOneKidRate={false}
      creditReturn={{ status: "none", isCreditPending: false, checkAgain: vi.fn(), dismiss: vi.fn() }}
      previewPicks={[]}
      swimmers={[]}
      skippedIndexes={new Set()}
      removedIndexes={new Set()}
      isLoading={false}
      previewError={null}
      submitError={null}
      canSubmit={false}
      isSubmitting={false}
      needsApproval={false}
      success={success}
      bookingMinAdvanceHours={16}
      balanceCents={null}
      totalPriceCents={0}
      serverShortfall={null}
      onClose={vi.fn()}
      onApplySuggestion={vi.fn()}
      onSkip={vi.fn()}
      onRemove={vi.fn()}
      onUnskip={vi.fn()}
      onBook={vi.fn()}
      onBackToCalendar={vi.fn()}
      onBackToDashboard={vi.fn()}
      onBuyPackage={vi.fn()}
      onAddCredit={vi.fn()}
      addCreditCents={null}
      isAddingCredit={false}
    />,
  );
}

describe("ReviewSheet SuccessContent — Add to calendar", () => {
  const approvedLesson = {
    startsAt: "2026-07-01T17:00:00.000Z",
    durationMinutes: 30 as const,
    status: "approved" as const,
  };
  const pendingLesson = {
    startsAt: "2026-07-08T17:00:00.000Z",
    durationMinutes: 30 as const,
    status: "pending" as const,
  };

  it("shows 'Add to calendar' with the token URL when exactly one lesson is confirmed", () => {
    renderSheet({
      confirmedCount: 1,
      pendingCount: 0,
      calendarToken: "fake-token-123",
      lessons: [approvedLesson],
    });
    const link = screen.getByTestId("batch-success-add-to-calendar");
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/calendar/fake-token-123");
    expect(link.textContent).toMatch(/Add to calendar/i);
  });

  it("shows 'Add all to calendar' when multiple lessons are confirmed", () => {
    renderSheet({
      confirmedCount: 2,
      pendingCount: 0,
      calendarToken: "fake-token-456",
      lessons: [approvedLesson, { ...approvedLesson, startsAt: "2026-07-08T17:00:00.000Z" }],
    });
    const link = screen.getByTestId("batch-success-add-to-calendar");
    expect(link.textContent).toMatch(/Add all to calendar/i);
  });

  it("hides the Add button when every lesson is still pending Jason's approval", () => {
    renderSheet({
      confirmedCount: 0,
      pendingCount: 2,
      calendarToken: null,
      lessons: [pendingLesson, { ...pendingLesson, startsAt: "2026-07-15T17:00:00.000Z" }],
    });
    expect(screen.queryByTestId("batch-success-add-to-calendar")).toBeNull();
    expect(screen.getByText(/calendar invite by email once Jason confirms/i)).toBeInTheDocument();
  });

  it("shows the button only for the confirmed subset and names both counts when mixed", () => {
    renderSheet({
      confirmedCount: 1,
      pendingCount: 2,
      calendarToken: "mixed-token",
      lessons: [approvedLesson, pendingLesson, { ...pendingLesson, startsAt: "2026-07-15T17:00:00.000Z" }],
    });
    const link = screen.getByTestId("batch-success-add-to-calendar");
    expect(link.getAttribute("href")).toBe("/calendar/mixed-token");
    // Heading summarises the mix ("1 confirmed, 2 waiting."), body copy
    // tells the parent the button only covers the confirmed subset.
    expect(screen.getByRole("heading", { level: 3, hidden: true }).textContent).toMatch(/1 confirmed,\s*2 waiting/);
    const body = screen
      .getByRole("heading", { level: 3, hidden: true })
      .parentElement?.querySelector("p")?.textContent ?? "";
    expect(body).toMatch(/1 confirmed lesson can be added to your calendar now/);
    expect(body).toMatch(/2 waiting lessons will come through once Jason confirms/);
  });
});
