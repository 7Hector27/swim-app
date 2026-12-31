import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockLogin, mockSignOut, mockRedirect } = vi.hoisted(() => ({
  mockLogin: vi.fn(async () => ({ error: null })),
  mockSignOut: vi.fn(),
  mockRedirect: vi.fn(),
}));

vi.mock("@/content/LoginContent/actions", () => ({ login: mockLogin }));
vi.mock("@/content/ResetPasswordContent/actions", () => ({ completeReset: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { signOut: mockSignOut } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: mockRedirect }));

import { forgotPassword } from "@/content/ForgotPasswordContent/actions";
import LoginContent from "@/content/LoginContent";
import ResetPasswordContent from "@/content/ResetPasswordContent";
import { logout } from "@/lib/logout";

function submit(label: string) {
  fireEvent.submit(screen.getByLabelText(label).closest("form")!);
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("login field errors", () => {
  it("names both empty fields and focuses the first", () => {
    render(<LoginContent />);
    submit("Email");
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("Enter your email.");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription("Enter your password.");
    expect(screen.getByLabelText("Email")).toHaveFocus();
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it("explains a malformed email and clears once it changes", () => {
    render(<LoginContent />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "nope" } });
    submit("Email");
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription(
      "Enter a valid email address.",
    );
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "nope@" } });
    expect(screen.getByLabelText("Email")).not.toHaveAttribute("aria-invalid");
  });
});

describe("reset password field errors", () => {
  it.each([
    ["", "", "New password", "Enter a new password."],
    ["abc", "abc", "New password", "Use at least 8 characters."],
    ["abcdefgh", "abcdefgi", "Confirm new password", "Passwords don't match."],
  ])("password %j, confirm %j", (password, confirm, label, message) => {
    render(<ResetPasswordContent tokenHash="token" type="recovery" />);
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: password } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: confirm } });
    submit("New password");
    expect(screen.getByLabelText(label)).toHaveAccessibleDescription(message);
    expect(screen.getByLabelText(label)).toHaveFocus();
  });
});

it("forgot password shows an error when the API can't be reached", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
  const formData = new FormData();
  formData.set("email", "parent@example.com");
  const state = await forgotPassword({ status: "idle", message: null }, formData);
  expect(state.status).toBe("error");
});

it("logging out leaves other devices signed in", async () => {
  await logout();
  expect(mockSignOut).toHaveBeenCalledWith({ scope: "local" });
});
