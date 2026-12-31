import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockFetch } = vi.hoisted(() => ({ mockFetch: vi.fn() }));

vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "http://localhost:3000" } }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import SignupContent from "@/content/SignupContent";

function submit() {
  fireEvent.submit(screen.getByLabelText("Full name").closest("form")!);
}

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

beforeEach(() => {
  mockFetch.mockReset();
  vi.stubGlobal("fetch", mockFetch);
  render(<SignupContent termsVersion="1" privacyVersion="1" paymentsRefundVersion="1" />);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("signup form errors", () => {
  it("explains every empty field in plain words and focuses the first", () => {
    submit();
    expect(screen.getByLabelText("Full name")).toHaveAccessibleDescription("Enter your full name.");
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("Enter your email.");
    expect(screen.getByLabelText("Your date of birth")).toHaveAccessibleDescription(
      "Enter your date of birth.",
    );
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription("Enter a password.");
    expect(screen.getByRole("checkbox")).toHaveAccessibleDescription(
      "Agree to the policies to create an account.",
    );
    expect(screen.getByLabelText("Full name")).toHaveFocus();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("explains a bad email, short password and mismatch, and keeps the checkbox", () => {
    fill("Full name", "Pat Doe");
    fill("Email", "nope");
    fill("Your date of birth", "1990-01-01");
    fill("Password", "abc");
    fill("Confirm password", "abd");
    fireEvent.click(screen.getByRole("checkbox"));
    submit();
    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription(
      "Enter a valid email address.",
    );
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
      "Use at least 8 characters.",
    );
    expect(screen.getByLabelText("Confirm password")).toHaveAccessibleDescription(
      "Passwords don't match.",
    );
    expect(screen.getByRole("checkbox")).toBeChecked();
    expect(screen.getByLabelText("Email")).toHaveFocus();
  });

  it("shows an error and keeps the form when the API can't be reached", async () => {
    mockFetch.mockRejectedValue(new TypeError("fetch failed"));
    fill("Full name", "Pat Doe");
    fill("Email", "pat@example.com");
    fill("Your date of birth", "1990-01-01");
    fill("Password", "long-enough");
    fill("Confirm password", "long-enough");
    fireEvent.click(screen.getByRole("checkbox"));
    submit();
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong. Please try again."),
    );
    expect(screen.getByLabelText("Email")).toHaveValue("pat@example.com");
    expect(screen.getByRole("checkbox")).toBeChecked();
  });

  it("opens the policies in a new tab", () => {
    for (const link of screen.getAllByRole("link", { name: /opens in a new tab/ })) {
      expect(link).toHaveAttribute("target", "_blank");
    }
  });
});
