import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockUpdateProfile, mockChangePassword } = vi.hoisted(() => ({
  mockUpdateProfile: vi.fn(),
  mockChangePassword: vi.fn(),
}));

vi.mock("@/content/AccountContent/actions", () => ({
  updateProfile: mockUpdateProfile,
  logout: vi.fn(),
}));
vi.mock("@/content/AccountContent/changePasswordAction", () => ({
  changePassword: mockChangePassword,
}));

import AccountSectionNav from "@/content/AccountContent/AccountSectionNav";
import EditProfileForm from "@/content/AccountContent/EditProfileForm";
import { formatNextLessonLabel, formatShortDollars } from "@/content/AccountContent/helpers";
import SecuritySection from "@/content/AccountContent/SecuritySection";

beforeEach(() => vi.clearAllMocks());

async function submit(buttonName: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: buttonName }));
  });
}

describe("EditProfileForm", () => {
  function renderAndEdit(fullName: string, phone: string) {
    render(<EditProfileForm initialFullName="Old Name" initialPhone="5625550100" email="a@b.c" />);
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: fullName } });
    fireEvent.change(screen.getByLabelText(/Phone/), { target: { value: phone } });
  }

  it("keeps the new values on screen after saving", async () => {
    mockUpdateProfile.mockResolvedValue({ status: "success" });
    renderAndEdit("New Name", "5625550199");
    await submit("Save changes");
    expect(screen.getByLabelText("Full name")).toHaveValue("New Name");
    expect(screen.getByLabelText(/Phone/)).toHaveValue("5625550199");
  });

  it("keeps what was typed after a mistake and links the error to its box", async () => {
    mockUpdateProfile.mockResolvedValue({
      status: "field_errors",
      errors: { fullName: "Enter your name." },
    });
    renderAndEdit("", "5625550199");
    await submit("Save changes");
    expect(screen.getByLabelText(/Phone/)).toHaveValue("5625550199");
    const nameInput = screen.getByLabelText("Full name");
    expect(nameInput).toBeInvalid();
    expect(nameInput).toHaveAccessibleDescription("Enter your name.");
  });
});

describe("SecuritySection password form", () => {
  function typePasswords() {
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    for (const label of ["Current password", "New password", "Confirm new password"]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: "typed-value" } });
    }
  }

  it("takes the closed form out of keyboard reach", () => {
    render(<SecuritySection />);
    const panel = screen.getByTestId("account-change-password-panel");
    expect(panel).toHaveAttribute("inert");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(panel).not.toHaveAttribute("inert");
  });

  it("keeps all three boxes after a wrong current password", async () => {
    mockChangePassword.mockResolvedValue({
      status: "field_errors",
      errors: { currentPassword: "That's not your current password." },
    });
    render(<SecuritySection />);
    typePasswords();
    await submit("Update password");
    expect(screen.getByLabelText("New password")).toHaveValue("typed-value");
    expect(screen.getByLabelText("Current password")).toHaveAccessibleDescription(
      "That's not your current password.",
    );
  });

  it("shows the length rule once when the new password is too short", async () => {
    mockChangePassword.mockResolvedValue({
      status: "field_errors",
      errors: { newPassword: "Must be at least 8 characters." },
    });
    render(<SecuritySection />);
    typePasswords();
    await submit("Update password");
    expect(screen.getAllByText("Must be at least 8 characters.")).toHaveLength(1);
  });

  it("empties the boxes after a successful change and on Cancel", async () => {
    mockChangePassword.mockResolvedValue({ status: "success", signedIn: true });
    render(<SecuritySection />);
    typePasswords();
    await submit("Update password");
    expect(screen.getByRole("status")).toHaveTextContent("Password updated.");
    expect(screen.getByLabelText("New password")).toHaveValue("");

    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "half" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByLabelText("New password")).toHaveValue("");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("AccountSectionNav", () => {
  it("gives the phone menu 44px targets", () => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    render(<AccountSectionNav items={[{ id: "profile", label: "Profile", icon: "user" }]} />);
    for (const link of screen.getAllByRole("link", { name: "Profile" })) {
      expect(link).toHaveClass("min-h-11");
    }
  });
});

describe("account formatters", () => {
  it("shows cents only when there are some", () => {
    expect(formatShortDollars(68_400)).toBe("$684");
    expect(formatShortDollars(17_950)).toBe("$179.50");
  });

  it("includes the date in the next lesson label", () => {
    expect(formatNextLessonLabel("2027-01-06T02:00:00.000Z")).toBe("Tue, Jan 5, 6:00 PM");
  });
});
