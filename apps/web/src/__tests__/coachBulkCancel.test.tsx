import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type {
  BulkCancelPreviewLesson,
  BulkCancelPreviewResponse,
  LessonLocation,
} from "@swim-app/shared";

const previewSpy = vi.fn();
const confirmSpy = vi.fn();

vi.mock("@/lib/api/coachBulkCancel", () => ({
  postBulkCancelPreview: (...args: unknown[]) => previewSpy(...args),
  postBulkCancelConfirm: (...args: unknown[]) => confirmSpy(...args),
}));

import CoachBulkCancelContent from "../content/CoachBulkCancelContent";

const TODAY = "2026-12-29"; // Tuesday

const POOL: LessonLocation = {
  id: "00000000-0000-0000-0000-000000000031",
  name: "Egret Park",
  address: "45 Ovation",
  city: "Irvine",
  state: "CA",
  zip: "92620",
  isHomePool: false,
  isActive: true,
  priority: 1,
  isDefaultHomePool: false,
  approvalStatus: "approved",
  approvalReason: null,
  driveTimeFailedAt: null,
};

function makeLesson(
  id: number,
  overrides: Partial<BulkCancelPreviewLesson>,
): BulkCancelPreviewLesson {
  return {
    lessonId: `lesson-${id}`,
    householdId: `household-${id}`,
    householdName: `Family ${id} household`,
    status: "approved",
    startsAt: "2026-12-31T00:00:00.000Z",
    startsAtLocalDisplay: "",
    durationMinutes: 30,
    locationId: POOL.id,
    locationName: POOL.name,
    swimmerFirstNames: ["Aldito"],
    refundCents: 6000,
    ...overrides,
  };
}

const LESSONS = [
  makeLesson(1, {}),
  makeLesson(2, { startsAt: "2026-12-31T00:30:00.000Z", swimmerFirstNames: ["Lily", "Timmy"] }),
  makeLesson(3, {
    status: "pending",
    startsAt: "2027-01-01T01:15:00.000Z",
    swimmerFirstNames: ["Max"],
    refundCents: 0,
  }),
];

function makePreview(lessons: BulkCancelPreviewLesson[]): BulkCancelPreviewResponse {
  return {
    startDate: TODAY,
    endDate: TODAY,
    startTime: null,
    endTime: null,
    locationId: null,
    locationName: null,
    approvedCount: lessons.filter((lesson) => lesson.status === "approved").length,
    pendingCount: lessons.filter((lesson) => lesson.status === "pending").length,
    householdCount: lessons.length,
    lessons,
    perHouseholdRefunds: lessons.map((lesson) => ({
      householdId: lesson.householdId,
      householdName: lesson.householdName,
      totalRefundCents: lesson.refundCents,
    })),
  };
}

function renderPage() {
  return render(
    <CoachBulkCancelContent
      accessToken="token"
      namedPools={[POOL]}
      today={TODAY}
      initialStartDate={TODAY}
      initialEndDate={TODAY}
      initialLocationId={null}
    />,
  );
}

const fromInput = () => screen.getByLabelText<HTMLInputElement>("From");
const toInput = () => screen.getByLabelText<HTMLInputElement>("To");
const clickButton = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const isPressed = (name: string) =>
  screen.getByRole("button", { name }).getAttribute("aria-pressed") === "true";
const actionButton = () => screen.findByRole("button", { name: "Cancel 2 lessons, decline 1 request" });

async function openConfirmStep() {
  const button = await actionButton();
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  return screen.getByRole("dialog");
}

beforeEach(() => {
  vi.clearAllMocks();
  // jsdom doesn't implement <dialog> methods.
  HTMLDialogElement.prototype.showModal = vi.fn(function open(this: HTMLDialogElement) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) {
    this.open = false;
  });
  previewSpy.mockResolvedValue({ ok: true, data: makePreview(LESSONS) });
  confirmSpy.mockResolvedValue({
    ok: true,
    data: {
      bulkCancellationId: "00000000-0000-0000-0000-000000000099",
      canceledLessonCount: 2,
      declinedLessonCount: 1,
      affectedHouseholdCount: 3,
      blockApplied: true,
    },
  });
});

describe("dates", () => {
  it("quick chips fill From and To, and editing a date switches to Custom", () => {
    renderPage();
    expect(isPressed("Today")).toBe(true);

    clickButton("Tomorrow");
    expect(fromInput().value).toBe("2026-12-30");
    expect(toInput().value).toBe("2026-12-30");
    expect(isPressed("Tomorrow")).toBe(true);

    clickButton("This week");
    expect(fromInput().value).toBe(TODAY);
    expect(toInput().value).toBe("2027-01-03");

    fireEvent.change(toInput(), { target: { value: "2027-01-01" } });
    expect(isPressed("Custom")).toBe(true);
    expect(isPressed("This week")).toBe(false);
  });

  it("drags the other end along when the range would flip", () => {
    renderPage();
    fireEvent.change(fromInput(), { target: { value: "2027-01-05" } });
    expect(toInput().value).toBe("2027-01-05");
    fireEvent.change(toInput(), { target: { value: "2027-01-02" } });
    expect(fromInput().value).toBe("2027-01-02");
  });
});

describe("blocking", () => {
  it("shows What to block only for Between with blocking on", () => {
    renderPage();
    expect(screen.queryByRole("group", { name: "What to block" })).toBeNull();
    expect(screen.queryByLabelText("Start time")).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Between" }));
    expect(screen.getByLabelText("Start time")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Just 4 to 6 PM" })).toBeChecked();

    fireEvent.click(screen.getByRole("switch", { name: /Block this time/ }));
    expect(screen.queryByRole("radio", { name: "Whole day" })).toBeNull();
    expect(screen.queryByText(/^Blocks /)).toBeNull();
  });

  it("the tag says exactly what gets blocked", () => {
    renderPage();
    clickButton("Tomorrow");
    expect(screen.getByText("Blocks all of Wed, Dec 30")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Between" }));
    expect(screen.getByText("Blocks 4 to 6 PM on Wed, Dec 30")).toBeInTheDocument();

    fireEvent.change(toInput(), { target: { value: "2026-12-31" } });
    expect(screen.getByText("Blocks 4 to 6 PM each day, Dec 30 to 31")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Whole day" }));
    expect(screen.getByText("Blocks all day, Dec 30 to 31")).toBeInTheDocument();
  });
});

describe("live preview", () => {
  it("loads without a Preview button and shows counts, days, and refunds", async () => {
    renderPage();
    await actionButton();
    const card = within(screen.getByRole("region", { name: "What gets canceled" }));

    const counts = card.getAllByRole("definition").map((count) => count.textContent);
    expect(counts).toEqual(["2", "1", "3", "$120"]);
    expect(card.getByText("Wed, Dec 30")).toBeInTheDocument();
    expect(card.getByText("Thu, Dec 31")).toBeInTheDocument();
    expect(card.getByText(/Lily & Timmy/)).toBeInTheDocument();
    expect(card.getByText("4:30 to 5:00 PM")).toBeInTheDocument();
    expect(card.getAllByText("Refund $60.00")).toHaveLength(2);
    expect(card.getByText("Request, declined")).toBeInTheDocument();
    expect(
      card.getByText(
        "3 families get one email each. Refunds go back to their balance. All of Tue, Dec 29 gets blocked.",
      ),
    ).toBeInTheDocument();
  });

  it("shows a request's refund too, so the rows add up to the total", async () => {
    previewSpy.mockResolvedValue({
      ok: true,
      data: makePreview([makeLesson(1, { status: "pending", refundCents: 4500 })]),
    });
    renderPage();
    expect(await screen.findByText("Request, declined")).toBeInTheDocument();
    expect(screen.getByText("Refund $45.00")).toBeInTheDocument();
  });

  it("debounces quick edits into one request and disables the button until it lands", async () => {
    renderPage();
    const button = await actionButton();
    await waitFor(() => expect(button).toBeEnabled());
    previewSpy.mockClear();

    clickButton("Tomorrow");
    fireEvent.click(screen.getByRole("radio", { name: "Between" }));
    fireEvent.change(screen.getByLabelText("Pool"), { target: { value: POOL.id } });
    expect(button).toBeDisabled();

    await waitFor(() => expect(button).toBeEnabled());
    expect(previewSpy).toHaveBeenCalledTimes(1);
    expect(previewSpy).toHaveBeenCalledWith("token", {
      startDate: "2026-12-30",
      endDate: "2026-12-30",
      locationId: POOL.id,
      startTime: "16:00",
      endTime: "18:00",
    });
  });

  it("ignores a slow response for an older form", async () => {
    let resolveFirst: (value: unknown) => void = () => {};
    previewSpy.mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)));
    previewSpy.mockResolvedValue({ ok: true, data: makePreview([]) });
    renderPage();
    await waitFor(() => expect(previewSpy).toHaveBeenCalledTimes(1));
    clickButton("Tomorrow");
    await screen.findByText("Nothing booked in this range.");

    resolveFirst({ ok: true, data: makePreview(LESSONS) });
    await Promise.resolve();
    expect(screen.getByText("Nothing booked in this range.")).toBeInTheDocument();
  });

  it("shows the empty state and disables the button when nothing matches", async () => {
    previewSpy.mockResolvedValue({ ok: true, data: makePreview([]) });
    renderPage();
    expect(await screen.findByText("Nothing booked in this range.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nothing to cancel" })).toBeDisabled();
  });

  it("blocks the action while the times are invalid", async () => {
    renderPage();
    const button = await actionButton();
    fireEvent.click(screen.getByRole("radio", { name: "Between" }));
    fireEvent.change(screen.getByLabelText("End time"), { target: { value: "15:00" } });
    expect(screen.getByRole("alert")).toHaveTextContent("The end time must be after the start time.");
    expect(button).toBeDisabled();
  });

  it("offers a retry when the preview fails", async () => {
    previewSpy.mockResolvedValueOnce({ ok: false, error: "network" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(async () => expect(await actionButton()).toBeEnabled());
  });
});

describe("message", () => {
  it("counts characters up to 500", () => {
    renderPage();
    const message = screen.getByLabelText<HTMLTextAreaElement>(/Message to families/);
    expect(message.maxLength).toBe(500);
    fireEvent.change(message, { target: { value: "Pool closed" } });
    expect(screen.getByText("11 / 500")).toBeInTheDocument();
  });
});

describe("confirm step", () => {
  it("does nothing until confirmed, then sends the form and shows the result", async () => {
    renderPage();
    clickButton("Tomorrow");
    fireEvent.click(screen.getByRole("radio", { name: "Between" }));
    fireEvent.click(screen.getByRole("radio", { name: "Whole day" }));
    fireEvent.change(screen.getByLabelText(/Message to families/), {
      target: { value: "Pool closed" },
    });

    const dialog = await openConfirmStep();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(within(dialog).getByText(/You can't undo this\./)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, continue" }));
    expect(await screen.findByText("2 lessons canceled")).toBeInTheDocument();
    expect(screen.getByText("1 request declined")).toBeInTheDocument();
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy).toHaveBeenCalledWith("token", {
      startDate: "2026-12-30",
      endDate: "2026-12-30",
      startTime: "16:00",
      endTime: "18:00",
      message: "Pool closed",
      blockRange: true,
      blockScope: "whole_day",
    });
  });

  it("Go back closes it without canceling", async () => {
    renderPage();
    const dialog = await openConfirmStep();
    fireEvent.click(within(dialog).getByRole("button", { name: "Go back" }));
    expect(HTMLDialogElement.prototype.close).toHaveBeenCalledTimes(1);
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("keeps the dialog open with an error when the request fails", async () => {
    confirmSpy.mockResolvedValue({ ok: false, error: "network" });
    renderPage();
    const dialog = await openConfirmStep();
    fireEvent.click(within(dialog).getByRole("button", { name: "Yes, continue" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("couldn't reach the server");
    expect(screen.queryByText("All set")).toBeNull();
  });
});
