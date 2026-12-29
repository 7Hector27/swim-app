import { vi, describe, it, expect, beforeEach } from "vitest";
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
    const modal = screen.getByTestId("account-pools-delete-modal");
    expect(
      within(modal).getByText(/Delete Carbajal Home Pool\?/),
    ).toBeInTheDocument();

    expect(mockDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("account-pools-delete-confirm"));
    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith("pool-1"));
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
