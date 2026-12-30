import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MeetListItem } from "@swim-app/shared";

const {
  mockDeleteMeet,
  mockPatchMeetHeader,
  mockReplaceMeetEntries,
  mockLoadMeetRoster,
  mockLoadCutSets,
  mockRefresh,
} = vi.hoisted(() => ({
  mockDeleteMeet: vi.fn(),
  mockPatchMeetHeader: vi.fn(),
  mockReplaceMeetEntries: vi.fn(),
  mockLoadMeetRoster: vi.fn(),
  mockLoadCutSets: vi.fn(),
  mockRefresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));
vi.mock("@/lib/actions/meets", () => ({
  deleteMeet: mockDeleteMeet,
  patchMeetHeader: mockPatchMeetHeader,
  replaceMeetEntries: mockReplaceMeetEntries,
  loadMeetRoster: mockLoadMeetRoster,
}));
vi.mock("@/lib/actions/cutSets", () => ({ loadCutSets: mockLoadCutSets }));

import MeetsPanel from "../MeetsPanel";

const TODAY = "2026-12-30";

function meet(overrides: Partial<MeetListItem>): MeetListItem {
  return {
    id: "meet-1",
    name: "Holiday Classic",
    startDate: "2026-12-18",
    endDate: "2026-12-20",
    course: "scm",
    standardSetId: "set-1",
    standardSetName: "USA Swimming Motivational",
    swimCount: 5,
    pbCount: 2,
    newCutCount: 1,
    firstSwimCount: 2,
    dqCount: 1,
    swimmerCount: 2,
    enteredCount: 2,
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

const FINISHED = meet({});
const MISSING_TIMES = meet({
  id: "meet-2",
  name: "Winter Splash",
  startDate: TODAY,
  endDate: TODAY,
  course: "scy",
  swimmerCount: 6,
  enteredCount: 2,
});
const UPCOMING = meet({
  id: "meet-3",
  name: "Spring Open",
  startDate: "2027-03-06",
  endDate: "2027-03-06",
  swimCount: 0,
  enteredCount: 0,
});

beforeEach(() => {
  vi.clearAllMocks();
  mockLoadCutSets.mockResolvedValue(null);
  mockLoadMeetRoster.mockResolvedValue(null);
  mockDeleteMeet.mockResolvedValue({ status: "success" });
  mockPatchMeetHeader.mockResolvedValue({ status: "success" });
  HTMLDialogElement.prototype.showModal = function showModal(
    this: HTMLDialogElement,
  ) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

describe("MeetsPanel", () => {
  it("asks for times for the latest started meet that is missing some", () => {
    render(
      <MeetsPanel
        meets={[FINISHED, MISSING_TIMES, UPCOMING]}
        todayIso={TODAY}
      />,
    );
    const card = within(screen.getByRole("region", { name: "Times needed" }));
    expect(
      card.getByRole("heading", { name: "Winter Splash" }),
    ).toBeInTheDocument();
    expect(
      card.getByText("Wed, Dec 30, SCY, USA Swimming cuts"),
    ).toBeInTheDocument();
    expect(card.getByText("2 of 6 swimmers entered")).toBeInTheDocument();
    expect(card.getByRole("link", { name: "Enter times" })).toHaveAttribute(
      "href",
      "/coach/meets/meet-2/enter",
    );
    // It isn't listed a second time below.
    expect(screen.getAllByText("Winter Splash")).toHaveLength(1);
  });

  it("has no times card for upcoming or finished meets", () => {
    render(<MeetsPanel meets={[FINISHED, UPCOMING]} todayIso={TODAY} />);
    expect(screen.queryByRole("region", { name: "Times needed" })).toBeNull();
  });

  it("shows the stat chips on a row", () => {
    render(<MeetsPanel meets={[FINISHED]} todayIso={TODAY} />);
    expect(screen.getByText("Dec 18 to 20, SCM")).toBeInTheDocument();
    for (const label of [
      "5 swims",
      "2 PBs",
      "1 new cut",
      "2 first swims",
      "1 DQ",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("filters by name", async () => {
    const user = userEvent.setup();
    render(<MeetsPanel meets={[FINISHED, UPCOMING]} todayIso={TODAY} />);
    await user.type(
      screen.getByRole("searchbox", { name: /search meets/i }),
      "spring",
    );
    expect(screen.queryByText("Holiday Classic")).toBeNull();
    expect(screen.getByText("Spring Open")).toBeInTheDocument();
  });

  it("deletes only after the confirm step", async () => {
    const user = userEvent.setup();
    render(<MeetsPanel meets={[FINISHED]} todayIso={TODAY} />);
    await user.click(
      screen.getByRole("button", { name: "More for Holiday Classic" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(mockDeleteMeet).not.toHaveBeenCalled();
    expect(
      screen.getByText(/its 5 recorded swims will be permanently deleted/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(mockDeleteMeet).toHaveBeenCalledWith("meet-1");
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("edits a meet without sending an unchanged course, which is locked once it has swims", async () => {
    const user = userEvent.setup();
    render(<MeetsPanel meets={[FINISHED]} todayIso={TODAY} />);
    await user.click(
      screen.getByRole("button", { name: "More for Holiday Classic" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));

    expect(screen.getByRole("radio", { name: /SCM/ })).toBeDisabled();
    const name = screen.getByLabelText("Meet name");
    await user.clear(name);
    await user.type(name, "Holiday Cup");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(mockPatchMeetHeader).toHaveBeenCalledWith("meet-1", {
      name: "Holiday Cup",
      startDate: "2026-12-18",
      endDate: "2026-12-20",
      standardSetId: "set-1",
    });
  });

  it("keeps the dialog open with the reason when an edit is refused", async () => {
    mockPatchMeetHeader.mockResolvedValue({
      status: "error",
      message: "Dates clash.",
    });
    const user = userEvent.setup();
    render(<MeetsPanel meets={[FINISHED]} todayIso={TODAY} />);
    await user.click(
      screen.getByRole("button", { name: "More for Holiday Classic" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Dates clash.")).toBeInTheDocument();
  });
});
