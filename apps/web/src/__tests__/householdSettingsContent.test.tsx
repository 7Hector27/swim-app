// UI tests for the restyled /household page. Cover owner vs viewer
// branches, the roles-explainer disclosure, the member ⋮ menu (keyboard
// + Escape), that picking a role submits straight away, that Remove
// and Make-owner still open their confirm/transfer dialogs, Copy on
// the active link row, and the Expires-in-Nh pill.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { HouseholdResponse, PendingInvite } from "@swim-app/shared";

const { mockChangeRole, mockRemove, mockLeave, mockGenerate, mockRevoke, mockTransfer } =
  vi.hoisted(() => ({
    mockChangeRole: vi.fn(),
    mockRemove: vi.fn(),
    mockLeave: vi.fn(),
    mockGenerate: vi.fn(),
    mockRevoke: vi.fn(),
    mockTransfer: vi.fn(),
  }));

vi.mock("@/content/HouseholdSettingsContent/actions", () => ({
  renameHouseholdAction: vi.fn(async () => ({ status: "idle" })),
  changeMemberRoleAction: mockChangeRole,
  removeMemberAction: mockRemove,
  leaveHouseholdAction: mockLeave,
  generateInviteAction: mockGenerate,
  revokeInviteAction: mockRevoke,
  transferOwnershipAction: mockTransfer,
}));

import HouseholdSettingsContent from "../content/HouseholdSettingsContent";

const OWNER_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01";
const MANAGER_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa02";
const VIEWER_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa03";

function makeHousehold(
  overrides: Partial<HouseholdResponse> = {},
): HouseholdResponse {
  return {
    id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    name: "Carbajal",
    myRole: "owner",
    members: [
      {
        profileId: OWNER_ID,
        isYou: true,
        role: "owner",
        fullName: "Hector Carbajal",
        joinedAt: "2024-01-01T00:00:00.000Z",
      },
      {
        profileId: MANAGER_ID,
        isYou: false,
        role: "manager",
        fullName: "Maria Carbajal",
        joinedAt: "2024-01-02T00:00:00.000Z",
      },
      {
        profileId: VIEWER_ID,
        isYou: false,
        role: "viewer",
        fullName: "Luis Carbajal",
        joinedAt: "2024-01-03T00:00:00.000Z",
      },
    ],
    swimmerIds: ["s1", "s2"],
    ...overrides,
  };
}

const INVITE = {
  id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa99",
  expiresAt: "2026-10-29T16:00:00.000Z",
  createdAt: "2026-10-26T16:00:00.000Z",
};

function pageElement(
  overrides: Partial<HouseholdResponse> = {},
  pendingInvite: PendingInvite = null,
) {
  return (
    <HouseholdSettingsContent
      household={makeHousehold(overrides)}
      pendingInvite={pendingInvite}
      accessToken="tok"
      nowIso="2026-10-26T17:00:00.000Z"
    />
  );
}

function renderPage(overrides: Partial<HouseholdResponse> = {}, pendingInvite: PendingInvite = null) {
  return render(pageElement(overrides, pendingInvite));
}

beforeEach(() => {
  // jsdom doesn't implement <dialog> methods — stub showModal + close so the
  // confirm dialogs actually open/close during the menu action tests.
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
  mockChangeRole.mockReset();
  mockRemove.mockReset();
  mockLeave.mockReset();
  mockGenerate.mockReset();
  mockRevoke.mockReset();
  mockTransfer.mockReset();
  mockChangeRole.mockResolvedValue({ status: "success" });
  mockGenerate.mockResolvedValue({ status: "idle" });
});

describe("HouseholdSettingsContent — hero", () => {
  it("shows the household name, member count, swimmer count, and eyebrow", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Carbajal" })).toBeInTheDocument();
    expect(screen.getByText("YOUR HOUSEHOLD")).toBeInTheDocument();
    expect(screen.getByText(/3 members · 2 swimmers/)).toBeInTheDocument();
  });

  it("singularizes the counts when appropriate", () => {
    renderPage({
      swimmerIds: ["s1"],
      members: [
        {
          profileId: OWNER_ID,
          isYou: true,
          role: "owner",
          fullName: "Solo Parent",
          joinedAt: "2024-01-01T00:00:00.000Z",
        },
      ],
    });
    expect(screen.getByText(/1 member · 1 swimmer$/)).toBeInTheDocument();
  });
});

describe("HouseholdSettingsContent — owner view", () => {
  it("renders the rename input and shows the three cards (name, members, invite, leave)", () => {
    renderPage();
    expect(screen.getByLabelText("Household name")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Household name" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Members" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Invite someone" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Leave household" })).toBeInTheDocument();
    expect(
      screen.getByText(/You\u2019re the owner\. To leave, make someone else the owner first/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Leave household/ })).not.toBeInTheDocument();
  });

  it("shows a ⋮ menu for each non-owner, non-self member", () => {
    renderPage();
    expect(screen.getByRole("button", { name: /Manage Maria Carbajal/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Manage Luis Carbajal/ })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Manage Hector Carbajal/ }),
    ).not.toBeInTheDocument();
  });

  it("shows the owner hint line under the members list", () => {
    renderPage();
    expect(
      screen.getByText(/Tap \u22EE to change someone\u2019s role or remove them\./i),
    ).toBeInTheDocument();
  });
});

describe("HouseholdSettingsContent — non-owner view", () => {
  it("shows the household name as text with the owner-only hint", () => {
    renderPage({ myRole: "viewer" });
    expect(screen.getByText(/Only the owner can rename the household\./)).toBeInTheDocument();
    expect(screen.queryByLabelText("Household name")).not.toBeInTheDocument();
    // Hero h1 still carries the name. Confirm the rename card also surfaces it as plain text
    // alongside the "owner-only" hint (same card, so DOM-neighbor check keeps this precise).
    const hint = screen.getByText(/Only the owner can rename the household\./);
    expect(hint.parentElement?.textContent).toContain("Carbajal");
  });

  it("hides the Invite card and hides every ⋮ menu button", () => {
    renderPage({ myRole: "viewer" });
    expect(screen.queryByRole("heading", { level: 2, name: "Invite someone" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Manage/ })).not.toBeInTheDocument();
  });

  it("shows the Leave household button and swaps the hint to 'Only the owner can change roles.'", () => {
    renderPage({ myRole: "viewer" });
    expect(screen.getByRole("button", { name: "Leave household" })).toBeInTheDocument();
    expect(screen.getByText(/Only the owner can change roles\./)).toBeInTheDocument();
  });
});

describe("Roles disclosure", () => {
  it("is closed by default and toggles aria-expanded on click", async () => {
    renderPage();
    const trigger = screen.getByRole("button", { name: /What can each role do\?/ });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/Everything, plus invites, roles, leaderboards/)).toBeInTheDocument();
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByText(/Everything, plus invites, roles, leaderboards/),
    ).not.toBeInTheDocument();
  });
});

describe("Member ⋮ menu — keyboard + Escape", () => {
  it("opens with ArrowDown, focuses the first item, and Escape closes it and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    renderPage();
    const trigger = screen.getByRole("button", { name: /Manage Maria Carbajal/ });
    trigger.focus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    await user.keyboard("{ArrowDown}");
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    const menu = screen.getByRole("menu", { name: /Actions for Maria Carbajal/ });
    const firstItem = within(menu).getByRole("menuitemradio", { name: /Manager/ });
    expect(document.activeElement).toBe(firstItem);

    await user.keyboard("{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(document.activeElement).toBe(trigger);
  });

  it("marks the current role as checked", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /Manage Maria Carbajal/ }));
    const menu = screen.getByRole("menu", { name: /Actions for Maria Carbajal/ });
    expect(within(menu).getByRole("menuitemradio", { name: /Manager/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(within(menu).getByRole("menuitemradio", { name: /Viewer/ })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });
});

describe("Member ⋮ menu — actions", () => {
  it("picking a different role calls changeMemberRoleAction with the new role", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /Manage Maria Carbajal/ }));
    const menu = screen.getByRole("menu", { name: /Actions for Maria Carbajal/ });
    await act(async () => {
      fireEvent.click(within(menu).getByRole("menuitemradio", { name: /Viewer/ }));
    });
    expect(mockChangeRole).toHaveBeenCalledTimes(1);
    const submittedForm = mockChangeRole.mock.calls[0]?.[2] as FormData;
    expect(submittedForm.get("role")).toBe("viewer");
  });

  it("picking Remove opens the confirm dialog", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /Manage Maria Carbajal/ }));
    const menu = screen.getByRole("menu", { name: /Actions for Maria Carbajal/ });
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Remove from household/ }));
    expect(
      screen.getByRole("heading", { level: 2, name: /Remove Maria Carbajal\?/ }),
    ).toBeInTheDocument();
  });

  it("picking Make owner opens the Transfer ownership dialog", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /Manage Maria Carbajal/ }));
    const menu = screen.getByRole("menu", { name: /Actions for Maria Carbajal/ });
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Make owner/ }));
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /Transfer ownership to Maria Carbajal\?/,
      }),
    ).toBeInTheDocument();
  });
});

describe("Invite card", () => {
  it("shows the Expires-in-Nh pill using the real expiry", () => {
    renderPage({}, {
      id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa99",
      expiresAt: "2026-10-29T16:00:00.000Z",
      createdAt: "2026-10-26T16:00:00.000Z",
    });
    expect(screen.getByText(/Expires in 71 h/)).toBeInTheDocument();
  });

  it("renders the Copy button after a fresh Generate and toggles to Copied!", async () => {
    mockGenerate.mockResolvedValue({
      status: "success",
      id: INVITE.id,
      url: "https://axiomaquatics.io/invite/abc-xyz",
      expiresAt: "2026-10-29T17:00:00.000Z",
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    const { rerender } = renderPage();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Generate new link/ }));
    });
    rerender(pageElement({}, INVITE));

    const copy = await screen.findByRole("button", { name: "Copy" });
    await act(async () => {
      fireEvent.click(copy);
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith("https://axiomaquatics.io/invite/abc-xyz");
    expect(screen.getByRole("button", { name: "Copied!" })).toBeInTheDocument();

    // Revoked: the server has no pending invite, so the dead link goes away.
    rerender(pageElement());
    expect(screen.queryByText("Active link")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Invite link")).not.toBeInTheDocument();
  });

  it("Revoke link opens the confirm dialog when a pending invite exists", () => {
    renderPage({}, {
      id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa99",
      expiresAt: "2026-10-29T16:00:00.000Z",
      createdAt: "2026-10-26T16:00:00.000Z",
    });
    fireEvent.click(screen.getByRole("button", { name: /Revoke link/ }));
    expect(
      screen.getByRole("heading", { level: 2, name: /Revoke invite link\?/ }),
    ).toBeInTheDocument();
  });
});

describe("Transfer ownership dialog", () => {
  it("asks for confirmation before anything is submitted", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /Manage Maria Carbajal/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Make owner/ }));
    const dialog = screen.getByRole("dialog", { name: /Transfer ownership to Maria/ });
    const continueButton = within(dialog).getByRole("button", { name: "Continue" });
    await act(async () => {
      fireEvent.click(continueButton);
    });

    expect(mockTransfer).not.toHaveBeenCalled();
    expect(within(dialog).getByText("Are you sure?")).toBeInTheDocument();
    // A reused element would turn into the submit button mid-click and submit.
    const transferButton = within(dialog).getByRole("button", { name: "Transfer ownership" });
    expect(transferButton).not.toBe(continueButton);
    expect(within(dialog).getByRole("button", { name: "Back" })).toHaveFocus();
  });
});

describe("Member list details", () => {
  it("marks the viewer's own row", () => {
    const household = makeHousehold({ myRole: "viewer" });
    renderPage({
      myRole: "viewer",
      members: household.members.map((member) => ({ ...member, isYou: member.role === "viewer" })),
    });
    expect(screen.getByText("Luis Carbajal").textContent).toMatch(/You$/);
    expect(screen.getByText("Hector Carbajal").textContent).not.toMatch(/You$/);
  });

  it("announces a removed member and moves focus to the message", () => {
    const { rerender } = renderPage();
    rerender(pageElement({ members: makeHousehold().members.slice(0, 2) }));
    expect(screen.getByText("Luis Carbajal was removed.")).toHaveFocus();
  });

  it("does not point a lone owner at a menu that isn't there", () => {
    renderPage({ members: makeHousehold().members.slice(0, 1) });
    expect(screen.queryByText(/\u22EE/)).not.toBeInTheDocument();
    expect(screen.getByText(/You\u2019re the only member/)).toBeInTheDocument();
  });
});
