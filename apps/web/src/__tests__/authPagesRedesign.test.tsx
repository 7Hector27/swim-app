import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

const { mockUseActionState } = vi.hoisted(() => ({ mockUseActionState: vi.fn() }));
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return { ...actual, useActionState: mockUseActionState };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: {
    href: string;
    children: React.ReactNode;
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("../content/LoginContent/actions", () => ({ login: vi.fn() }));
vi.mock("../content/SignupContent/actions", () => ({ signup: vi.fn() }));

import LoginContent from "../content/LoginContent/LoginContent";
import SignupContent from "../content/SignupContent/SignupContent";

const SIGNUP_PROPS = {
  termsVersion: "2026-11-11",
  privacyVersion: "2026-11-11",
  paymentsRefundVersion: "2026-11-11",
};

beforeEach(() => {
  mockUseActionState.mockReturnValue([{ status: "idle" }, vi.fn(), false]);
});

describe("LoginContent — AuthShell redesign", () => {
  it("renders the welcome title and subtitle", () => {
    render(<LoginContent />);
    expect(
      screen.getByRole("heading", { name: "Welcome back." }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Sign in to book lessons and follow your swimmer's progress."),
    ).toBeInTheDocument();
  });

  it("has an email field, a password field with show/hide toggle, and a forgot-password link", () => {
    render(<LoginContent />);
    expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "Show password" })).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Forgot your password?" }),
    ).toHaveAttribute("href", "/forgot-password");
  });

  it("has a 'Create an account' footer link to /signup", () => {
    render(<LoginContent />);
    expect(
      screen.getByRole("link", { name: "Create an account" }),
    ).toHaveAttribute("href", "/signup");
  });

  it("preserves the returnTo query in the signup footer link", () => {
    render(<LoginContent returnTo="/dashboard/lessons" />);
    expect(
      screen.getByRole("link", { name: "Create an account" }),
    ).toHaveAttribute("href", "/signup?returnTo=%2Fdashboard%2Flessons");
  });

  it("renders the form-level error banner when the action returns an error", () => {
    mockUseActionState.mockReturnValue([
      { error: "Email or password is incorrect." },
      vi.fn(),
      false,
    ]);
    render(<LoginContent />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Email or password is incorrect.");
  });

  it("shows the password-reset notice when provided", () => {
    render(<LoginContent notice="Password updated. Log in with your new password." />);
    expect(
      screen.getByText("Password updated. Log in with your new password."),
    ).toBeInTheDocument();
  });
});

describe("SignupContent — AuthShell redesign", () => {
  it("renders the create-account title and subtitle", () => {
    render(<SignupContent {...SIGNUP_PROPS} />);
    expect(
      screen.getByRole("heading", { name: "Create your account." }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Book lessons with Coach Jason and track your swimmer's progress.",
      ),
    ).toBeInTheDocument();
  });

  it("does not render the ABOUT YOU / PASSWORD section labels", () => {
    render(<SignupContent {...SIGNUP_PROPS} />);
    expect(screen.queryByText("ABOUT YOU")).not.toBeInTheDocument();
    expect(screen.queryByText("PASSWORD")).not.toBeInTheDocument();
  });

  it("keeps field DOM/tab order: full name → email → phone → DOB → password → confirm", () => {
    const { container } = render(<SignupContent {...SIGNUP_PROPS} />);
    const form = container.querySelector("form");
    expect(form).not.toBeNull();
    const inputs = within(form!).getAllByRole("textbox").map((el) => el.id);
    // Only textbox-role inputs here: fullName, email, phone. Date and password
    // inputs don't have the textbox role, so assert them with getByLabelText.
    expect(inputs).toEqual(["fullName", "email", "phone"]);
    expect(screen.getByLabelText("Your date of birth").id).toBe("birthDate");
    expect(screen.getByLabelText("Password").id).toBe("password");
    expect(screen.getByLabelText("Confirm password").id).toBe("confirmPassword");

    // Tab-order sanity: the password field precedes the confirm field in the
    // DOM even though they render side-by-side on tablet/desktop.
    const pwd = screen.getByLabelText("Password");
    const confirm = screen.getByLabelText("Confirm password");
    expect(pwd.compareDocumentPosition(confirm) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("marks the 8+ characters check as 'not met' until the password reaches 8 characters", () => {
    const { container } = render(<SignupContent {...SIGNUP_PROPS} />);
    const liveRegion = container.querySelector("[aria-live='polite'].flex");
    expect(liveRegion).not.toBeNull();
    expect(liveRegion!.textContent).toMatch(/8\+ characters, not met/);

    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "short" } });
    expect(liveRegion!.textContent).toMatch(/8\+ characters, not met/);

    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "longenough" } });
    expect(liveRegion!.textContent).toMatch(/8\+ characters, met/);
  });

  it("marks the 'Passwords match' check live when both fields match", () => {
    const { container } = render(<SignupContent {...SIGNUP_PROPS} />);
    const liveRegion = container.querySelector("[aria-live='polite'].flex");
    expect(liveRegion).not.toBeNull();
    expect(liveRegion!.textContent).toMatch(/Passwords match, not met/);

    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "longenough" } });
    expect(liveRegion!.textContent).toMatch(/Passwords match, not met/);

    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "longenough" },
    });
    expect(liveRegion!.textContent).toMatch(/Passwords match, met/);
  });

  it("announces password-check status politely to screen readers", () => {
    const { container } = render(<SignupContent {...SIGNUP_PROPS} />);
    const liveRegion = container.querySelector("[aria-live='polite'].flex");
    expect(liveRegion).not.toBeNull();
    expect(liveRegion).toHaveAttribute("aria-live", "polite");
  });

  it("surfaces 'Passwords don't match.' when the two fields differ at submit", () => {
    render(<SignupContent {...SIGNUP_PROPS} />);
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "longenough" } });
    fireEvent.change(screen.getByLabelText("Confirm password"), {
      target: { value: "different!" },
    });
    fireEvent.submit(screen.getByRole("button", { name: "Create account" }).closest("form")!);
    expect(screen.getByText("Passwords don't match.")).toBeInTheDocument();
  });

  it("renders the terms checkbox with Terms, Privacy, and Payments & Refund links", () => {
    render(<SignupContent {...SIGNUP_PROPS} />);
    expect(screen.getByRole("link", { name: /^Terms of Service/  })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: /^Privacy Policy/  })).toHaveAttribute("href", "/privacy");
    expect(
      screen.getByRole("link", { name: /^Payments & Refund Policy/  }),
    ).toHaveAttribute("href", "/refund-policy");
  });

  it("renders a 'Log in' footer link to /login, with returnTo preserved", () => {
    render(<SignupContent {...SIGNUP_PROPS} returnTo="/dashboard/lessons" />);
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute(
      "href",
      "/login?returnTo=%2Fdashboard%2Flessons",
    );
  });

  it("disables the submit button when the entered DOB puts the user under 18", () => {
    render(<SignupContent {...SIGNUP_PROPS} />);
    const dob = screen.getByLabelText("Your date of birth");
    fireEvent.change(dob, { target: { value: "2020-01-01" } });
    const button = screen.getByRole("button", { name: "Create account" });
    expect(button).toBeDisabled();
  });

  it("surfaces an API field_errors entry inline (fullName, email, etc.)", () => {
    mockUseActionState.mockReturnValue([
      {
        status: "field_errors",
        errors: { email: "Invalid email" },
      },
      vi.fn(),
      false,
    ]);
    render(<SignupContent {...SIGNUP_PROPS} />);
    expect(screen.getByText("Invalid email")).toBeInTheDocument();
  });

  it("surfaces a form-level error banner when the action returns status=error", () => {
    mockUseActionState.mockReturnValue([
      { status: "error", message: "The policies were updated. Refresh and try again." },
      vi.fn(),
      false,
    ]);
    render(<SignupContent {...SIGNUP_PROPS} />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The policies were updated. Refresh and try again.",
    );
  });
});
