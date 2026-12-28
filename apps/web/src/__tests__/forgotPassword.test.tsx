import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const { mockUseActionState } = vi.hoisted(() => ({ mockUseActionState: vi.fn() }));
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return { ...actual, useActionState: mockUseActionState };
});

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

vi.mock("../content/ForgotPasswordContent/actions", () => ({
  forgotPassword: vi.fn(),
}));

import ForgotPasswordContent from "../content/ForgotPasswordContent/ForgotPasswordContent";
import type { ForgotPasswordState } from "../content/ForgotPasswordContent/actions";

const idle: ForgotPasswordState = { status: "idle", message: null };
const submitted: ForgotPasswordState = {
  status: "submitted",
  message: "If there's an account for that email, we've sent a reset link.",
};
const errored: ForgotPasswordState = {
  status: "error",
  message: "Something went wrong. Please try again in a moment.",
};

let mockFormAction: ReturnType<typeof vi.fn>;

beforeEach(() => {
  mockFormAction = vi.fn();
  mockUseActionState.mockReturnValue([idle, mockFormAction, false]);
});

// Cooldown tests swap to fake timers inside the test; make sure we revert so
// the shared setup's default (only Date faked) is restored for the next test.
afterEach(() => {
  vi.useRealTimers();
});

describe("ForgotPasswordContent — state 1 (enter email)", () => {
  it("renders the hero, email field, primary button and footer link", () => {
    render(<ForgotPasswordContent />);
    expect(
      screen.getByRole("heading", { name: "Forgot your password?" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Enter your email and we'll send you a link to reset it."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAttribute("type", "email");
    expect(
      screen.getByRole("button", { name: "Send reset link" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to sign in" }),
    ).toHaveAttribute("href", "/login");
  });

  it("invokes the server action when the form is submitted", () => {
    render(<ForgotPasswordContent />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "jane@example.com" },
    });
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);
    expect(mockFormAction).toHaveBeenCalledTimes(1);
    const fd = mockFormAction.mock.calls[0]?.[0] as FormData;
    expect(fd.get("email")).toBe("jane@example.com");
  });

  it("shows the server-error banner only when the action returns status=error", () => {
    mockUseActionState.mockReturnValue([errored, mockFormAction, false]);
    render(<ForgotPasswordContent />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(
      "Something went wrong. Please try again in a moment.",
    );
  });

  it("blocks submit and shows an inline error when the email is empty", () => {
    render(<ForgotPasswordContent />);
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);

    expect(mockFormAction).not.toHaveBeenCalled();
    const input = screen.getByLabelText("Email");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", "email-error");
    expect(screen.getByText("Enter your email.")).toBeInTheDocument();
    // Stays on the form view.
    expect(
      screen.queryByRole("heading", { name: "Check your email." }),
    ).not.toBeInTheDocument();
  });

  it("blocks submit and shows an inline error when the email is badly formatted", () => {
    render(<ForgotPasswordContent />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "not-an-email" },
    });
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);

    expect(mockFormAction).not.toHaveBeenCalled();
    const input = screen.getByLabelText("Email");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", "email-error");
    expect(
      screen.getByText("Enter a valid email address."),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Check your email." }),
    ).not.toBeInTheDocument();
  });
});

describe("ForgotPasswordContent — state 2 (reset link sent)", () => {
  it("transitions to the sent view after a successful submit and echoes the email", () => {
    const { rerender } = render(<ForgotPasswordContent />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "jane@example.com" },
    });
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);

    mockUseActionState.mockReturnValue([submitted, mockFormAction, false]);
    rerender(<ForgotPasswordContent />);

    expect(
      screen.getByRole("heading", { name: "Reset link sent." }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Check your email." }),
    ).toBeInTheDocument();
    expect(screen.getByText("jane@example.com")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Back to sign in/ }),
    ).toHaveAttribute("href", "/login");
  });

  it("shows the sent view for an unknown email the same way (no account-existence leak)", () => {
    const { rerender } = render(<ForgotPasswordContent />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "nobody@example.com" },
    });
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);

    mockUseActionState.mockReturnValue([submitted, mockFormAction, false]);
    rerender(<ForgotPasswordContent />);

    expect(
      screen.getByRole("heading", { name: "Check your email." }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        (_text, node) =>
          node?.textContent ===
          "If an account exists for nobody@example.com, a reset link is on its way.",
      ),
    ).toBeInTheDocument();
  });

  it("renders a disabled 'Send again in Ns' button on arrival in the sent view (60s cooldown)", () => {
    const { rerender } = render(<ForgotPasswordContent />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "jane@example.com" },
    });
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);

    mockUseActionState.mockReturnValue([submitted, mockFormAction, false]);
    rerender(<ForgotPasswordContent />);

    const resend = screen.getByRole("button", { name: /Send again in \d+s/ });
    expect(resend).toBeDisabled();
    // Starts at the full cooldown window.
    expect(resend.textContent).toMatch(/Send again in 60s/);
  });

  it("'Use a different one' clears the cooldown so a fresh send can fire immediately", () => {
    const { rerender } = render(<ForgotPasswordContent />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "jane@example.com" },
    });
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);

    mockUseActionState.mockReturnValue([submitted, mockFormAction, false]);
    rerender(<ForgotPasswordContent />);

    // Jump back to the form view via "Use a different one".
    fireEvent.click(screen.getByRole("button", { name: "Use a different one" }));
    expect(screen.getByLabelText("Email")).toBeInTheDocument();

    // Submit again — form action should fire with the chosen email.
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);
    expect(mockFormAction).toHaveBeenCalledTimes(2);
  });

  it("'Use a different one' returns to the form with the email pre-filled", () => {
    const { rerender } = render(<ForgotPasswordContent />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "jane@example.com" },
    });
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);

    mockUseActionState.mockReturnValue([submitted, mockFormAction, false]);
    rerender(<ForgotPasswordContent />);

    fireEvent.click(screen.getByRole("button", { name: "Use a different one" }));

    const email = screen.getByLabelText("Email") as HTMLInputElement;
    expect(email).toBeInTheDocument();
    expect(email.value).toBe("jane@example.com");
  });

  it("moves focus to the 'Check your email.' heading on the sent view", () => {
    const { rerender } = render(<ForgotPasswordContent />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "jane@example.com" },
    });
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);

    mockUseActionState.mockReturnValue([submitted, mockFormAction, false]);
    rerender(<ForgotPasswordContent />);

    const heading = screen.getByRole("heading", { name: "Check your email." });
    expect(heading).toHaveFocus();
  });

  it("wraps the sent-view status in an aria-live=polite region", () => {
    const { rerender, container } = render(<ForgotPasswordContent />);
    fireEvent.change(screen.getByLabelText("Email"), {
      target: { value: "jane@example.com" },
    });
    fireEvent.submit(screen.getByLabelText("Email").closest("form")!);

    mockUseActionState.mockReturnValue([submitted, mockFormAction, false]);
    rerender(<ForgotPasswordContent />);

    const live = container.querySelector("[aria-live='polite']");
    expect(live).not.toBeNull();
    expect(live!.textContent).toMatch(/Check your email\./);
  });
});
