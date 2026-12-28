import { vi, describe, it, expect, beforeEach } from "vitest";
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

vi.mock("../content/ResetPasswordContent/actions", () => ({
  completeReset: vi.fn(),
}));

import ResetPasswordContent from "../content/ResetPasswordContent/ResetPasswordContent";

const VALID_LINK_PROPS = { tokenHash: "good-token-hash", type: "recovery" };
const EXPIRED_LINK_PROPS = { tokenHash: null, type: null };

let mockFormAction: ReturnType<typeof vi.fn>;

beforeEach(() => {
  mockFormAction = vi.fn();
  mockUseActionState.mockReturnValue([{ status: "idle" }, mockFormAction, false]);
});

describe("ResetPasswordContent — state 1 (set a new password)", () => {
  it("renders the hero, form fields, live checks, and submit button", () => {
    render(<ResetPasswordContent {...VALID_LINK_PROPS} />);
    expect(
      screen.getByRole("heading", { name: "Set a new password." }),
    ).toBeInTheDocument();
    expect(screen.getByText("Use at least 8 characters.")).toBeInTheDocument();
    expect(screen.getByLabelText("New password")).toHaveAttribute(
      "type",
      "password",
    );
    expect(screen.getByLabelText("Confirm new password")).toHaveAttribute(
      "type",
      "password",
    );
    expect(screen.getByText("8+ characters")).toBeInTheDocument();
    expect(screen.getByText("Passwords match")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Update password" }),
    ).toBeInTheDocument();
  });

  it("marks the live checks met as the inputs update", () => {
    const { container } = render(<ResetPasswordContent {...VALID_LINK_PROPS} />);
    const live = container.querySelector("[aria-live='polite']");
    expect(live).not.toBeNull();
    expect(live!.textContent).toMatch(/8\+ characters, not met/);
    expect(live!.textContent).toMatch(/Passwords match, not met/);

    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "longenough" },
    });
    expect(live!.textContent).toMatch(/8\+ characters, met/);
    expect(live!.textContent).toMatch(/Passwords match, not met/);

    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "longenough" },
    });
    expect(live!.textContent).toMatch(/Passwords match, met/);
  });

  it("blocks submit and shows an inline mismatch error when the two passwords differ", () => {
    render(<ResetPasswordContent {...VALID_LINK_PROPS} />);
    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "longenough" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "different!" },
    });

    const form = screen.getByLabelText("New password").closest("form")!;
    fireEvent.submit(form);

    expect(screen.getByText("Passwords don't match.")).toBeInTheDocument();
    expect(mockFormAction).not.toHaveBeenCalled();
  });

  it("surfaces the server 'weak_password' response as a form-level error", () => {
    mockUseActionState.mockReturnValue([
      { status: "weak_password" },
      mockFormAction,
      false,
    ]);
    render(<ResetPasswordContent {...VALID_LINK_PROPS} />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/at least 8 characters/);
  });

  it("surfaces an API 'error' response verbatim", () => {
    mockUseActionState.mockReturnValue([
      { status: "error", message: "Could not update your password. Please try again." },
      mockFormAction,
      false,
    ]);
    render(<ResetPasswordContent {...VALID_LINK_PROPS} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(
      "Could not update your password. Please try again.",
    );
  });
});

describe("ResetPasswordContent — state 2 (after saving)", () => {
  it("renders the success view with focus on the heading when state=success", () => {
    mockUseActionState.mockReturnValue([
      { status: "success" },
      mockFormAction,
      false,
    ]);
    render(<ResetPasswordContent {...VALID_LINK_PROPS} />);
    expect(
      screen.getByRole("heading", { name: "You're all set." }),
    ).toBeInTheDocument();
    const subHeading = screen.getByRole("heading", { name: "Password updated." });
    expect(subHeading).toBeInTheDocument();
    expect(subHeading).toHaveFocus();
    expect(
      screen.getByText("Sign in with your new password."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Sign in" }),
    ).toHaveAttribute("href", "/login");
  });

  it("wraps the success status in an aria-live=polite region", () => {
    mockUseActionState.mockReturnValue([
      { status: "success" },
      mockFormAction,
      false,
    ]);
    const { container } = render(<ResetPasswordContent {...VALID_LINK_PROPS} />);
    const live = container.querySelector("[aria-live='polite']");
    expect(live).not.toBeNull();
    expect(live!.textContent).toMatch(/Password updated\./);
  });
});

describe("ResetPasswordContent — state 3 (expired or invalid link)", () => {
  it("shows the expired state when the URL has no token / type", () => {
    render(<ResetPasswordContent {...EXPIRED_LINK_PROPS} />);
    expect(
      screen.getByRole("heading", { name: "Link expired." }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "This link has expired." }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Set a new password." }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("New password"),
    ).not.toBeInTheDocument();
  });

  it("'Send a new link' primary button points at /forgot-password", () => {
    render(<ResetPasswordContent {...EXPIRED_LINK_PROPS} />);
    const button = screen.getByRole("link", { name: "Send a new link" });
    expect(button).toHaveAttribute("href", "/forgot-password");
  });

  it("'Back to sign in' link points at /login", () => {
    render(<ResetPasswordContent {...EXPIRED_LINK_PROPS} />);
    expect(
      screen.getByRole("link", { name: "Back to sign in" }),
    ).toHaveAttribute("href", "/login");
  });

  it("flips to the expired state when the server returns 'invalid_link' after submit", () => {
    mockUseActionState.mockReturnValue([
      { status: "invalid_link" },
      mockFormAction,
      false,
    ]);
    render(<ResetPasswordContent {...VALID_LINK_PROPS} />);
    expect(
      screen.getByRole("heading", { name: "Link expired." }),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText("New password"),
    ).not.toBeInTheDocument();
  });

  it("shows the expired state when the link's type is not 'recovery'", () => {
    render(<ResetPasswordContent tokenHash="abc" type="signup" />);
    expect(
      screen.getByRole("heading", { name: "Link expired." }),
    ).toBeInTheDocument();
  });
});
