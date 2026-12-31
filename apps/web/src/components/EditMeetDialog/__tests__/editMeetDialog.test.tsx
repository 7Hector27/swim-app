import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CoachSwimmer } from "@swim-app/shared";

const { mockPatch, mockReplace, mockLoadRoster, mockRefresh } = vi.hoisted(
  () => ({
    mockPatch: vi.fn(),
    mockReplace: vi.fn(),
    mockLoadRoster: vi.fn(),
    mockRefresh: vi.fn(),
  }),
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));
vi.mock("@/lib/actions/meets", () => ({
  patchMeetHeader: mockPatch,
  replaceMeetEntries: mockReplace,
  loadMeetRoster: mockLoadRoster,
}));
vi.mock("@/lib/actions/cutSets", () => ({
  loadCutSets: vi.fn().mockResolvedValue(null),
}));

import EditMeetDialog from "..";

function swimmer(id: string, lastName: string): CoachSwimmer {
  return {
    id,
    firstName: id,
    lastName,
    age: 9,
    sex: "female",
    isPublic: false,
    memberNames: [],
    householdName: null,
    currentLeagues: [],
    clubs: [],
    lastLesson: null,
    nextLesson: null,
    birthMonthYear: "2017-01",
    createdAt: "2024-01-01T00:00:00Z",
    updatedAt: "2024-01-01T00:00:00Z",
  };
}

// Zoe has times, Yara is only on the list, Abby isn't on the meet.
const ROSTER = {
  swimmers: [
    swimmer("Abby", "Adams"),
    swimmer("Yara", "Young"),
    swimmer("Zoe", "Zane"),
  ],
  groups: [
    { league: "club", swimmerIds: ["Abby"] },
    { league: "summer_league", swimmerIds: ["Zoe"] },
  ],
  rosterIds: ["Zoe", "Yara"],
  idsWithTimes: ["Zoe"],
};
const onClose = vi.fn();
const onDelete = vi.fn();

async function openSwimmers() {
  const user = userEvent.setup();
  render(
    <EditMeetDialog
      meet={{
        id: "meet-1",
        name: "Winter Meet",
        startDate: "2026-12-30",
        endDate: "2026-12-30",
        course: "scy",
        standardSetId: "set-1",
        standardSetName: "USA Swimming Motivational",
        swimCount: 1,
        swimmerCount: 2,
      }}
      onClose={onClose}
      onDelete={onDelete}
    />,
  );
  const change = screen.getByRole("button", { name: "Change who's swimming" });
  await waitFor(() => expect(change).toBeEnabled());
  await user.click(change);
  return user;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockLoadRoster.mockResolvedValue(ROSTER);
  mockPatch.mockResolvedValue({ status: "success" });
  mockReplace.mockResolvedValue({ status: "success" });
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

describe("EditMeetDialog, who's swimming", () => {
  it("locks swimmers with times and lists Everyone first", async () => {
    await openSwimmers();
    expect(screen.getByText("2 picked")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Zoe/ })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: /Zoe/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Yara/ })).toBeEnabled();
    expect(screen.getAllByText("Has times at this meet")).toHaveLength(1);
    expect(
      screen.getByText(/Swimmers with times stay checked/),
    ).toBeInTheDocument();
    const groups = within(screen.getByRole("group", { name: "Add a group" }));
    expect(
      groups.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["+Everyone3", "+Club Swim1", "+Seahawks1"]);
    // Swimmers with times, then the rest of the meet, then everyone else.
    expect(
      screen
        .getAllByRole("checkbox")
        .map((box) => box.closest("li")?.textContent),
    ).toEqual([
      expect.stringContaining("Zoe"),
      expect.stringContaining("Yara"),
      expect.stringContaining("Abby"),
    ]);
  });

  it("keeps locked swimmers when a whole group is unpicked", async () => {
    const user = await openSwimmers();
    const everyone = screen.getByRole("button", { name: /Everyone/ });
    await user.click(everyone);
    expect(screen.getByText("3 picked")).toBeInTheDocument();
    await user.click(everyone);
    expect(screen.getByText("1 picked")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Zoe/ })).toBeChecked();
  });

  it("saves the picks kept with Done", async () => {
    const user = await openSwimmers();
    await user.click(screen.getByRole("checkbox", { name: /Yara/ }));
    await user.click(screen.getByRole("checkbox", { name: /Abby/ }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(mockReplace).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mockReplace).toHaveBeenCalledWith("meet-1", ["Zoe", "Abby"]),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it("drops the picks on Back and on Escape, and doesn't save an unchanged list", async () => {
    const user = await openSwimmers();
    await user.click(screen.getByRole("checkbox", { name: /Abby/ }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText("2 swimmers")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Change who's swimming" }),
    );
    await user.click(screen.getByRole("checkbox", { name: /Abby/ }));
    fireEvent(
      screen.getByRole("dialog"),
      new Event("cancel", { cancelable: true }),
    );
    expect(
      screen.getByRole("heading", { name: "Edit meet" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockPatch).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("stays open with the reason when the list is refused", async () => {
    mockReplace.mockResolvedValue({
      status: "error",
      message: "Zoe has times.",
    });
    const user = await openSwimmers();
    await user.click(screen.getByRole("checkbox", { name: /Abby/ }));
    await user.click(screen.getByRole("button", { name: "Done" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Zoe has times.",
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("can't be closed while it saves, so an error is never missed", async () => {
    let finishSave: (result: {
      status: string;
      message: string;
    }) => void = () => {};
    mockPatch.mockReturnValue(
      new Promise((resolve) => {
        finishSave = resolve;
      }),
    );
    const user = await openSwimmers();
    await user.click(screen.getByRole("button", { name: "Done" }));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Close" })).toBeDisabled();
    const dialog = screen.getByRole("dialog");
    fireEvent.click(dialog);
    const escape = new Event("cancel", { cancelable: true });
    fireEvent(dialog, escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(onClose).not.toHaveBeenCalled();

    finishSave({ status: "error", message: "Couldn't save." });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't save.",
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("can try again when the list doesn't load", async () => {
    mockLoadRoster.mockResolvedValueOnce(null);
    const user = userEvent.setup();
    render(
      <EditMeetDialog
        meet={{
          id: "meet-1",
          name: "Winter Meet",
          startDate: "2026-12-30",
          endDate: "2026-12-30",
          course: "scy",
          standardSetId: "set-1",
          standardSetName: "USA",
          swimCount: 0,
          swimmerCount: 2,
        }}
        onClose={onClose}
        onDelete={onDelete}
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Change who's swimming" }),
      ).toBeEnabled(),
    );
  });
});
