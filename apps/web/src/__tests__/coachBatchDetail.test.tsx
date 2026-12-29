import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const { mockBack, mockApprove, mockDecline, mockCancel } = vi.hoisted(() => ({
  mockBack: vi.fn(),
  mockApprove: vi.fn(),
  mockDecline: vi.fn(),
  mockCancel: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ back: mockBack }) }));
vi.mock("../content/CoachBatchDetailContent/actions", () => ({
  approveAllAction: mockApprove,
  declineAllAction: mockDecline,
  cancelAllAction: mockCancel,
}));

import type { CoachBatchDetail, CoachBatchLesson, LessonStatus } from "@swim-app/shared";

import CoachBatchDetailContent from "../content/CoachBatchDetailContent/CoachBatchDetailContent";

const BATCH_ID = "aaaaaaaa-0000-4000-8000-000000000001";
const HOUSEHOLD_ID = "bbbbbbbb-0000-4000-8000-000000000002";
const LESSON_IDS = [6, 7, 8].map((day) => `cccccccc-0000-4000-8000-00000000000${day}`);

function makeLesson(index: number, status: LessonStatus): CoachBatchLesson {
  return {
    id: LESSON_IDS[index]!,
    startsAt: `2027-01-0${index + 7}T00:00:00.000Z`,
    durationMinutes: 30,
    type: "private",
    status,
    locationId: "dddddddd-0000-4000-8000-000000000003",
    locationName: "Carbajal Home Pool",
    swimmers: [
      {
        swimmerId: "eeeeeeee-0000-4000-8000-000000000004",
        firstName: "Lily",
        lastName: "Carbajal",
      },
    ],
    chargeAmountCents: ["canceled", "declined"].includes(status) ? null : 6000,
  };
}

function makeBatch(statuses: LessonStatus[], overrides: Partial<CoachBatchDetail> = {}) {
  const lessons = statuses.map((status, index) => makeLesson(index, status));
  const cancelableCount = statuses.filter((status) =>
    ["pending", "approved"].includes(status),
  ).length;
  const batch: CoachBatchDetail = {
    id: BATCH_ID,
    mode: "manual",
    householdId: HOUSEHOLD_ID,
    householdName: "Carbajal family",
    ownerFullName: "Hector Carbajal",
    balanceCents: 43000,
    createdByName: "Hector Carbajal",
    createdAt: "2026-12-29T17:17:00.000Z",
    lessons,
    cancelRemaining: { lessonCount: cancelableCount, refundCents: cancelableCount * 6000 },
    ...overrides,
  };
  return batch;
}

const allConfirmed = makeBatch(["approved", "approved", "approved"]);
const allPending = makeBatch(["pending", "pending", "pending"]);
const mixed = makeBatch(["approved", "approved", "pending"]);

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom doesn't implement the <dialog> methods.
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.open = false;
  });
});

describe("hero", () => {
  it("shows the date range, title, swimmer, pool, and shared length", () => {
    render(<CoachBatchDetailContent batch={allConfirmed} />);
    expect(screen.getByText("Booked together · Wed, Jan 6 to Fri, Jan 8")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "3 lessons" })).toBeInTheDocument();
    expect(screen.getByText("Lily Carbajal")).toBeInTheDocument();
    expect(screen.getByText("Carbajal Home Pool")).toBeInTheDocument();
    expect(screen.getByText("30 min each")).toBeInTheDocument();
  });

  it("says Requested together while nothing is confirmed", () => {
    render(<CoachBatchDetailContent batch={allPending} />);
    expect(screen.getByText(/^Requested together/)).toBeInTheDocument();
  });

  it.each([
    ["all confirmed", allConfirmed, "All confirmed"],
    ["all pending", allPending, "3 requests"],
    ["mixed", mixed, "2 confirmed · 1 request"],
  ])("tags an %s batch", (_name, batch, label) => {
    render(<CoachBatchDetailContent batch={batch} />);
    expect(screen.getByTestId("batch-status-tag")).toHaveTextContent(label);
  });

  it("hides Approve and Decline when there are no requests", () => {
    render(<CoachBatchDetailContent batch={allConfirmed} />);
    expect(screen.queryByRole("button", { name: /^approve/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^decline/i })).toBeNull();
  });

  it("counts only the open requests on Approve all", () => {
    render(<CoachBatchDetailContent batch={makeBatch(["approved", "pending", "pending"])} />);
    expect(screen.getByRole("button", { name: "Approve all 2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Decline all" })).toBeInTheDocument();
  });

  it("approves the batch", async () => {
    mockApprove.mockResolvedValue({ status: "success" });
    render(<CoachBatchDetailContent batch={allPending} />);
    fireEvent.click(screen.getByRole("button", { name: "Approve all 3" }));
    await waitFor(() => expect(mockApprove).toHaveBeenCalledTimes(1));
    expect(mockApprove.mock.calls[0]![0]).toBe(BATCH_ID);
  });

  it("asks before declining", async () => {
    mockDecline.mockResolvedValue({ status: "success" });
    render(<CoachBatchDetailContent batch={allPending} />);
    fireEvent.click(screen.getByRole("button", { name: "Decline all" }));
    expect(mockDecline).not.toHaveBeenCalled();

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Decline all 3 requests?")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: /^decline all/i }));
    await waitFor(() => expect(mockDecline).toHaveBeenCalledTimes(1));
  });
});

describe("back link", () => {
  function setPreviousPage(url: string) {
    vi.stubGlobal("navigation", {
      currentEntry: { index: 1 },
      entries: () => [{ url }, { url: "http://localhost/coach/batches/1" }],
    });
  }

  afterEach(() => vi.unstubAllGlobals());

  it.each(["/coach/notifications", "/coach/schedule?view=week", "/dashboard"])(
    "goes back to %s",
    (path) => {
      setPreviousPage(`http://localhost${path}`);
      render(<CoachBatchDetailContent batch={allConfirmed} />);
      fireEvent.click(screen.getByRole("link", { name: "Back" }));
      expect(mockBack).toHaveBeenCalledTimes(1);
    },
  );

  it("falls back to Schedule from anywhere else", () => {
    setPreviousPage("http://localhost/login");
    render(<CoachBatchDetailContent batch={allConfirmed} />);
    const link = screen.getByRole("link", { name: "Back" });
    fireEvent.click(link);
    expect(mockBack).not.toHaveBeenCalled();
    expect(link).toHaveAttribute("href", "/coach/schedule");
  });
});

describe("lessons card", () => {
  it("links each row to its lesson page", () => {
    render(<CoachBatchDetailContent batch={mixed} />);
    const links = LESSON_IDS.map((lessonId) =>
      screen
        .getAllByRole("link")
        .find((link) => link.getAttribute("href") === `/coach/lessons/${lessonId}`),
    );
    expect(links[0]).toHaveAccessibleName(
      "Wednesday, Jan 6, 4:00 to 4:30 PM · Lily, Confirmed",
    );
    expect(links[1]).toBeDefined();
    expect(links[2]).toHaveAccessibleName("Friday, Jan 8, 4:00 to 4:30 PM · Lily, Request");
  });

  it("labels canceled and declined rows", () => {
    render(<CoachBatchDetailContent batch={makeBatch(["approved", "canceled", "declined"])} />);
    expect(screen.getByRole("link", { name: /Jan 7.*Canceled$/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Jan 8.*Declined$/ })).toBeInTheDocument();
  });
});

describe("booking card", () => {
  it("shows what a confirmed batch was charged and links to the family", () => {
    render(<CoachBatchDetailContent batch={allConfirmed} />);
    expect(screen.getByRole("link", { name: /Carbajal family/ })).toHaveAttribute(
      "href",
      `/coach/families/${HOUSEHOLD_ID}`,
    );
    expect(screen.getByText("Booked by")).toBeInTheDocument();
    expect(screen.getByText("Tue, Dec 29 · 9:17 AM")).toBeInTheDocument();
    expect(screen.getByText("Charged")).toBeInTheDocument();
    expect(screen.getByText("$180.00 from balance")).toBeInTheDocument();
    expect(screen.getByText("$430.00")).toBeInTheDocument();
  });

  it("says the money is held while the batch is pending", () => {
    render(<CoachBatchDetailContent batch={allPending} />);
    expect(screen.getByText("Requested by")).toBeInTheDocument();
    expect(screen.getByText("Requested on")).toBeInTheDocument();
    expect(screen.getByText("Total")).toBeInTheDocument();
    expect(screen.getByText("$180.00 held from balance")).toBeInTheDocument();
    expect(screen.getByText(/The family gets one email either way\./)).toBeInTheDocument();
  });
});

describe("change card", () => {
  it("is hidden while everything is pending", () => {
    render(<CoachBatchDetailContent batch={allPending} />);
    expect(screen.queryByText("Change these lessons")).toBeNull();
  });

  it("is hidden once no lesson can be canceled", () => {
    const pastBatch = makeBatch(["approved", "approved"], {
      cancelRemaining: { lessonCount: 0, refundCents: 0 },
    });
    render(<CoachBatchDetailContent batch={pastBatch} />);
    expect(screen.queryByText("Change these lessons")).toBeNull();
  });

  it("confirms with the refund before canceling, then closes", async () => {
    mockCancel.mockResolvedValue({ status: "success" });
    render(<CoachBatchDetailContent batch={allConfirmed} />);
    expect(
      screen.getByText(/Canceling all refunds \$180\.00 to the family's balance/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel all 3 lessons" }));
    expect(mockCancel).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Cancel all 3 lessons?")).toBeInTheDocument();
    expect(within(dialog).getByText("$180.00")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: /^cancel lessons/i }));
    await waitFor(() => expect(mockCancel).toHaveBeenCalledTimes(1));
    expect(mockCancel.mock.calls[0]![0]).toBe(BATCH_ID);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps the dialog open and shows the error when canceling fails", async () => {
    mockCancel.mockResolvedValue({ status: "error", message: "Could not cancel these lessons." });
    render(<CoachBatchDetailContent batch={allConfirmed} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel all 3 lessons" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^cancel lessons/i }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Could not cancel these lessons.",
    );
  });
});
