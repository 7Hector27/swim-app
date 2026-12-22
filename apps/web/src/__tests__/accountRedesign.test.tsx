import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/content/AccountContent/actions", () => ({
  logout: vi.fn(),
  updateProfile: vi.fn(async () => ({ status: "idle" })),
}));
vi.mock("@/content/AccountContent/changePasswordAction", () => ({
  changePassword: vi.fn(async () => ({ status: "idle" })),
}));

import EditProfileForm from "../content/AccountContent/EditProfileForm";
import SecuritySection from "../content/AccountContent/SecuritySection";

describe("EditProfileForm — Save changes dirty state", () => {
  it("renders Save changes disabled until the user edits a field", () => {
    render(
      <EditProfileForm
        initialFullName="Aldo Quintero"
        initialPhone={null}
        email="aldo@mail.com"
      />,
    );
    const save = screen.getByTestId("account-save-changes") as HTMLButtonElement;
    expect(save).toBeDisabled();

    fireEvent.input(screen.getByLabelText(/full name/i), {
      target: { value: "Aldo Q." },
    });
    expect(save).not.toBeDisabled();
  });

  it("renders the email as a read-only field with the sign-in copy", () => {
    render(
      <EditProfileForm
        initialFullName="Aldo Quintero"
        initialPhone={null}
        email="aldo@mail.com"
      />,
    );
    const email = screen.getByLabelText(/^email$/i) as HTMLInputElement;
    expect(email).toHaveAttribute("readonly");
    expect(email.value).toBe("aldo@mail.com");
    expect(screen.getByText(/this is your sign-in email/i)).toBeInTheDocument();
  });

  it("does not render a Role field (dropped in the redesign)", () => {
    render(
      <EditProfileForm
        initialFullName="Aldo Quintero"
        initialPhone={null}
        email="aldo@mail.com"
      />,
    );
    expect(screen.queryByText(/^role$/i)).toBeNull();
  });
});

describe("SecuritySection — password reveal", () => {
  it("renders Change password collapsed with aria-expanded=false, and reveals the form on click", async () => {
    vi.useFakeTimers();
    try {
      render(<SecuritySection />);
      const toggle = screen.getByTestId("account-change-password-toggle");
      expect(toggle).toHaveAttribute("aria-expanded", "false");

      const panel = screen.getByTestId("account-change-password-panel");
      expect(panel).toHaveAttribute("data-state", "closed");
      expect(panel).toHaveAttribute("aria-hidden", "true");

      await act(async () => {
        fireEvent.click(toggle);
      });

      const openPanel = screen.getByTestId("account-change-password-panel");
      expect(openPanel).toHaveAttribute("data-state", "open");
      expect(openPanel).toHaveAttribute("aria-hidden", "false");

      // Focus is moved to the current-password field once the reveal
      // settles (200ms).
      await act(async () => {
        await vi.advanceTimersByTimeAsync(220);
      });
      await waitFor(() => {
        expect(document.activeElement?.id).toBe("currentPassword");
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
