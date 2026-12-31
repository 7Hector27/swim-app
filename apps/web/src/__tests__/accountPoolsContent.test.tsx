import { vi, describe, it, expect, beforeAll, beforeEach } from "vitest";
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";

import type { LessonLocation } from "@swim-app/shared";

const { mockCreate, mockPatch, mockDelete } = vi.hoisted(() => ({
  mockCreate: vi.fn(),
  mockPatch: vi.fn(),
  mockDelete: vi.fn(),
}));

vi.mock("../content/AccountPoolsContent/actions", () => ({
  createParentHomePoolAction: (...args: unknown[]) => mockCreate(...args),
  patchParentHomePoolAction: (...args: unknown[]) => mockPatch(...args),
  deleteParentHomePoolAction: (...args: unknown[]) => mockDelete(...args),
}));

import AccountPoolsContent from "../content/AccountPoolsContent/AccountPoolsContent";

function pool(overrides: Partial<LessonLocation> = {}): LessonLocation {
  return {
    id: "pool-1",
    name: "Carbajal Home Pool",
    address: "15333 Culver Dr Ste 800",
    city: "Irvine",
    state: "CA",
    zip: "92604",
    isHomePool: true,
    isActive: true,
    priority: 999,
    isDefaultHomePool: false,
    approvalStatus: "approved",
    approvalReason: null,
    driveTimeFailedAt: null,
    ...overrides,
  };
}

// jsdom has no modal dialogs.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
});

beforeEach(() => {
  mockCreate.mockReset();
  mockPatch.mockReset();
  mockDelete.mockReset();
});

describe("AccountPoolsContent — status chips", () => {
  it("renders the Default chip when a pool is the default home pool", () => {
    render(
      <AccountPoolsContent
        initialPools={[pool({ isDefaultHomePool: true, approvalStatus: "approved" })]}
      />,
    );
    expect(screen.getByTestId("account-pools-default-chip")).toHaveTextContent(
      /Default/,
    );
  });

  it("renders the Approved chip for an approved pool", () => {
    render(<AccountPoolsContent initialPools={[pool({ approvalStatus: "approved" })]} />);
    expect(screen.getByTestId("account-pools-approved-chip")).toHaveTextContent(
      /Approved/,
    );
  });

  it("renders the Waiting for Jason chip for a pending pool", () => {
    render(<AccountPoolsContent initialPools={[pool({ approvalStatus: "pending" })]} />);
    expect(screen.getByTestId("account-pools-pending-chip")).toHaveTextContent(
      /Waiting for Jason/,
    );
  });

  it("renders the Not approved chip for a rejected pool", () => {
    render(
      <AccountPoolsContent
        initialPools={[pool({ approvalStatus: "rejected", approvalReason: "Too far" })]}
      />,
    );
    expect(screen.getByTestId("account-pools-rejected-chip")).toHaveTextContent(
      /Not approved/,
    );
    expect(screen.getByTestId("account-pools-rejection-reason")).toHaveTextContent(
      /Too far/,
    );
  });
});

describe("AccountPoolsContent — pending note", () => {
  it("shows the pending note only on pending pools", () => {
    render(
      <AccountPoolsContent
        initialPools={[
          pool({ id: "a", approvalStatus: "approved" }),
          pool({ id: "b", name: "Grandma's Pool", approvalStatus: "pending" }),
        ]}
      />,
    );
    const notes = screen.getAllByTestId("account-pools-pending-note");
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveTextContent(/needs to approve this pool/);
    expect(notes[0]).toHaveTextContent(/email/);
  });

  it("does not show the pending note on an approved pool", () => {
    render(<AccountPoolsContent initialPools={[pool({ approvalStatus: "approved" })]} />);
    expect(screen.queryByTestId("account-pools-pending-note")).not.toBeInTheDocument();
  });
});

describe("AccountPoolsContent — row actions", () => {
  it("renders Edit and Delete on every pool and Make default only on non-default approved pools", () => {
    render(
      <AccountPoolsContent
        initialPools={[
          pool({ id: "a", isDefaultHomePool: true, approvalStatus: "approved" }),
          pool({ id: "b", name: "Grandma", approvalStatus: "approved" }),
          pool({ id: "c", name: "Cabin", approvalStatus: "pending" }),
        ]}
      />,
    );
    // The phone + tablet action rows are both in the DOM (hidden via CSS
    // at the other breakpoint). Count the tablet-row ids ("" suffix) so
    // each pool contributes exactly one match.
    expect(screen.getAllByTestId("account-pools-edit")).toHaveLength(3);
    expect(screen.getAllByTestId("account-pools-delete")).toHaveLength(3);
    // Only the non-default approved pool should offer "Make default".
    expect(screen.getAllByTestId("account-pools-make-default")).toHaveLength(1);
  });

  it("confirms deletion before calling the delete action", async () => {
    mockDelete.mockResolvedValue({ kind: "ok" });
    render(<AccountPoolsContent initialPools={[pool()]} />);

    fireEvent.click(screen.getByTestId("account-pools-delete"));
    const modal = screen.getByRole("dialog", { name: "Delete Carbajal Home Pool?" });

    expect(mockDelete).not.toHaveBeenCalled();
    fireEvent.click(within(modal).getByRole("button", { name: "Delete pool" }));
    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith("pool-1"));
    const message = await screen.findByTestId("account-pools-created");
    expect(message).toHaveTextContent("Carbajal Home Pool was deleted.");
    expect(message).toHaveFocus();
  });
});

describe("AccountPoolsContent — make default", () => {
  it("promotes a non-default approved pool and demotes the previous default", async () => {
    mockPatch.mockResolvedValue({
      kind: "ok",
      data: pool({ id: "b", name: "Grandma", approvalStatus: "approved", isDefaultHomePool: true }),
    });
    render(
      <AccountPoolsContent
        initialPools={[
          pool({ id: "a", isDefaultHomePool: true, approvalStatus: "approved" }),
          pool({ id: "b", name: "Grandma", approvalStatus: "approved" }),
        ]}
      />,
    );
    expect(screen.getAllByTestId("account-pools-default-chip")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("account-pools-make-default"));
    await waitFor(() =>
      expect(mockPatch).toHaveBeenCalledWith("b", { isDefault: true }),
    );
    await waitFor(() => {
      const chips = screen.getAllByTestId("account-pools-default-chip");
      expect(chips).toHaveLength(1);
      expect(chips[0]!.closest("[data-testid=\"account-pools-row\"]")).toHaveTextContent(
        /Grandma/,
      );
    });
  });
});

describe("AccountPoolsContent — empty state", () => {
  it("renders the empty state and its primary Add button when there are no active pools", () => {
    render(<AccountPoolsContent initialPools={[]} />);
    const empty = screen.getByTestId("account-pools-empty");
    expect(
      within(empty).getByText(/No home pools yet/),
    ).toBeInTheDocument();
    expect(
      within(empty).getByText(/Have a pool at home/),
    ).toBeInTheDocument();
    expect(screen.getByTestId("account-pools-empty-add")).toHaveTextContent(
      /Add a home pool/,
    );
  });

  it("opens the add form from the empty state's Add button", () => {
    render(<AccountPoolsContent initialPools={[]} />);
    fireEvent.click(screen.getByTestId("account-pools-empty-add"));
    expect(screen.getByTestId("account-pools-form")).toBeInTheDocument();
  });
});

describe("AccountPoolsContent — add flow", () => {
  function addDefaultPool() {
    fireEvent.click(screen.getByTestId("account-pools-add-open"));
    const form = within(screen.getByTestId("account-pools-form"));
    fireEvent.change(form.getByLabelText("Pool name"), { target: { value: "Grandma" } });
    fireEvent.change(form.getByLabelText("Street address"), { target: { value: "1 Test St" } });
    fireEvent.change(form.getByLabelText("City"), { target: { value: "Irvine" } });
    fireEvent.change(form.getByLabelText("State"), { target: { value: "CA" } });
    fireEvent.change(form.getByLabelText("Zip"), { target: { value: "92604" } });
    fireEvent.click(form.getByLabelText(/Make this my default/));
    fireEvent.click(form.getByTestId("account-pools-submit"));
  }

  it.each([
    ["keeps the approved default and says so", false, /Carbajal Home Pool/],
    ["moves the Default chip when the server made the new pool the default", true, /Grandma/],
  ])("%s", async (_title, isNewDefault, defaultRow) => {
    mockCreate.mockResolvedValue({
      kind: "ok",
      data: {
        pool: pool({
          id: "b",
          name: "Grandma",
          approvalStatus: "pending",
          isDefaultHomePool: isNewDefault,
        }),
        driveMinutesToNearestSharedPool: 10,
      },
    });
    render(<AccountPoolsContent initialPools={[pool({ id: "a", isDefaultHomePool: true })]} />);
    addDefaultPool();

    const message = await screen.findByTestId("account-pools-created");
    const chips = screen.getAllByTestId("account-pools-default-chip");
    expect(chips).toHaveLength(1);
    expect(chips[0]!.closest('[data-testid="account-pools-row"]')).toHaveTextContent(defaultRow);
    if (isNewDefault) {
      expect(message).not.toHaveTextContent("stays your default");
    } else {
      expect(message).toHaveTextContent("Carbajal Home Pool stays your default for now.");
    }
  });

  it("opens the add form when the dashed Add a home pool card is clicked", () => {
    render(<AccountPoolsContent initialPools={[pool()]} />);
    fireEvent.click(screen.getByTestId("account-pools-add-open"));
    expect(screen.getByTestId("account-pools-form")).toBeInTheDocument();
  });
});

describe("AccountPoolsContent: editing", () => {
  function editAndSave(label: string, value: string) {
    fireEvent.click(screen.getAllByTestId("account-pools-edit")[0]!);
    const form = within(screen.getByTestId("account-pools-edit-form"));
    fireEvent.change(form.getByLabelText(label), { target: { value } });
    fireEvent.click(form.getByTestId("account-pools-submit"));
  }

  it.each(["approved", "rejected"] as const)(
    "says a rename of an %s pool is saved and nothing about approval",
    async (approvalStatus) => {
      mockPatch.mockResolvedValue({ kind: "ok", data: pool({ name: "New name", approvalStatus }) });
      render(<AccountPoolsContent initialPools={[pool({ approvalStatus })]} />);
      editAndSave("Pool name", "New name");

      const message = await screen.findByTestId("account-pools-created");
      expect(mockPatch).toHaveBeenCalledWith("pool-1", { name: "New name" });
      expect(message).toHaveTextContent("Your changes to New name are saved.");
      expect(message).not.toHaveTextContent(/approval|live/);
    },
  );

  it("says a new address needs approval again", async () => {
    mockPatch.mockResolvedValue({ kind: "ok", data: pool({ approvalStatus: "pending" }) });
    render(<AccountPoolsContent initialPools={[pool()]} />);
    editAndSave("Zip", "92618");
    expect(await screen.findByTestId("account-pools-created")).toHaveTextContent(
      "waiting for Coach Jason's approval",
    );
  });

  it("opens the form inside the card and moves focus to its title", () => {
    render(<AccountPoolsContent initialPools={[pool(), pool({ id: "b", name: "Grandma" })]} />);
    fireEvent.click(screen.getAllByTestId("account-pools-edit")[0]!);
    expect(screen.getByRole("heading", { name: "Edit Carbajal Home Pool" })).toHaveFocus();
    expect(screen.getAllByTestId("account-pools-row")[0]).toContainElement(
      screen.getByTestId("account-pools-edit-form"),
    );
  });

  it("points at each wrong field and focuses the first one", () => {
    render(<AccountPoolsContent initialPools={[pool()]} />);
    fireEvent.click(screen.getByTestId("account-pools-add-open"));
    const form = within(screen.getByTestId("account-pools-form"));
    fireEvent.change(form.getByLabelText("Pool name"), { target: { value: "Grandma" } });
    fireEvent.change(form.getByLabelText("Zip"), { target: { value: "abc" } });
    fireEvent.click(form.getByTestId("account-pools-submit"));

    expect(mockCreate).not.toHaveBeenCalled();
    expect(form.getByLabelText("Street address")).toHaveFocus();
    expect(form.getByLabelText("Zip")).toHaveAccessibleDescription("Enter a 5-digit zip code.");
    expect(form.getByLabelText("Pool name")).toBeValid();
  });

  it("links to every lesson that blocks the change", async () => {
    mockPatch.mockResolvedValue({
      kind: "blocked_by_lessons",
      blocked: {
        error: "home_pool_hide_blocked",
        lessons: [
          { lessonId: "lesson-1", startsAt: "2027-01-14T00:00:00.000Z", swimmerFirstNames: ["Lucia"] },
        ],
      },
    });
    render(<AccountPoolsContent initialPools={[pool()]} />);
    editAndSave("Zip", "92618");
    const dialog = await screen.findByRole("dialog", { name: "This pool has upcoming lessons" });
    expect(within(dialog).getByRole("link", { name: /Lucia/ })).toHaveAttribute(
      "href",
      "/dashboard/lessons/lesson-1",
    );
  });
});

describe("AccountPoolsContent: order, failures and viewers", () => {
  it("lists the default pool first", () => {
    render(
      <AccountPoolsContent
        initialPools={[pool(), pool({ id: "b", name: "Grandma", isDefaultHomePool: true })]}
      />,
    );
    expect(screen.getAllByTestId("account-pools-row")[0]).toHaveTextContent("Grandma");
  });

  it("says so when a pool can't be made the default", async () => {
    mockPatch.mockResolvedValue({ kind: "error", message: "Could not save the change." });
    render(<AccountPoolsContent initialPools={[pool()]} />);
    fireEvent.click(screen.getByTestId("account-pools-make-default"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save the change.");
  });

  it("shows viewers the pools without any buttons", () => {
    render(<AccountPoolsContent initialPools={[pool()]} isViewer />);
    expect(screen.getByText("Carbajal Home Pool")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByTestId("account-pools-viewer-note")).toBeInTheDocument();
  });
});

describe("AccountPoolsContent: one thing at a time", () => {
  it("locks every pool's buttons while a form is open", () => {
    render(<AccountPoolsContent initialPools={[pool(), pool({ id: "b", name: "Grandma" })]} />);
    fireEvent.click(screen.getAllByTestId("account-pools-edit")[0]!);
    for (const name of ["Edit", "Make default", "Delete"]) {
      for (const button of screen.getAllByRole("button", { name })) expect(button).toBeDisabled();
    }
  });

  it("closes the delete window with Escape and returns focus to its button", () => {
    render(<AccountPoolsContent initialPools={[pool()]} />);
    const deleteButton = screen.getByTestId("account-pools-delete");
    deleteButton.focus();
    fireEvent.click(deleteButton);
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(deleteButton).toHaveFocus();
  });

  it("keeps the delete window open while the pool is being deleted", async () => {
    let finishDelete: (result: { kind: "error"; message: string }) => void = () => {};
    mockDelete.mockReturnValue(
      new Promise((resolve) => {
        finishDelete = resolve;
      }),
    );
    render(<AccountPoolsContent initialPools={[pool()]} />);
    fireEvent.click(screen.getByTestId("account-pools-delete"));
    const dialog = screen.getByRole<HTMLDialogElement>("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete pool" }));
    dialog.open = false;
    fireEvent(dialog, new Event("close"));
    expect(dialog.open).toBe(true);
    finishDelete({ kind: "error", message: "Could not delete it." });
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Could not delete it.");
  });
});
