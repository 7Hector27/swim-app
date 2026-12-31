import { vi, describe, it, expect, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const { resendActionMock } = vi.hoisted(() => ({
  resendActionMock: vi.fn(),
}));

vi.mock("../content/SignupContent/actions", () => ({
  resendConfirmationAction: resendActionMock,
}));

import SuccessScreen from "../content/SignupContent/SuccessScreen";

beforeEach(() => {
  vi.clearAllMocks();
  // Default: the server action resolves to "sent" (the quiet default
  // that starts the 60s cooldown regardless of whether Supabase found
  // the account). Tests that want "idle" override this.
  resendActionMock.mockResolvedValue({ status: "sent" });
});

describe("SuccessScreen — email echo", () => {
  it("echoes the signup email in the body copy", () => {
    render(
      <SuccessScreen email="jane@example.com" onSignUpAgain={() => {}} />,
    );
    expect(screen.getByTestId("signup-success-email")).toHaveTextContent(
      "jane@example.com",
    );
  });

  it("reads the same whether or not the email has an account, with a way to log in", () => {
    render(
      <SuccessScreen
        email="jane@example.com"
        returnTo="/dashboard/lessons"
        onSignUpAgain={() => {}}
      />,
    );
    expect(
      screen.getByText(/If this email is new here, a confirmation link is on its way/),
    ).toHaveTextContent("Already have an account? Log in.");
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute(
      "href",
      "/login?returnTo=%2Fdashboard%2Flessons",
    );
  });

  it("renders the Fraunces heading and moves focus to it on mount", () => {
    render(
      <SuccessScreen email="jane@example.com" onSignUpAgain={() => {}} />,
    );
    const heading = screen.getByRole("heading", { name: "Check your email." });
    expect(heading).toBe(document.activeElement);
  });
});

// URL-safe base64 token (43 chars) — same shape as /app/invite/[token]/page.tsx
// accepts, so SuccessScreen's invite-row regex matches this but not /invite/garbage.
const VALID_INVITE_TOKEN = "testtokenxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx1";

describe("SuccessScreen — invite row", () => {
  it("renders the invite row only when returnTo points to /invite/<valid token>", () => {
    const { rerender } = render(
      <SuccessScreen email="jane@example.com" onSignUpAgain={() => {}} />,
    );
    // No returnTo: no invite row.
    expect(screen.queryByTestId("signup-success-invite-row")).toBeNull();

    rerender(
      <SuccessScreen
        email="jane@example.com"
        returnTo="/dashboard"
        onSignUpAgain={() => {}}
      />,
    );
    // Non-invite returnTo: still no invite row.
    expect(screen.queryByTestId("signup-success-invite-row")).toBeNull();

    rerender(
      <SuccessScreen
        email="jane@example.com"
        returnTo={`/invite/${VALID_INVITE_TOKEN}`}
        onSignUpAgain={() => {}}
      />,
    );
    const row = screen.getByTestId("signup-success-invite-row");
    expect(row).toHaveTextContent(
      "After you confirm, you'll come back to finish joining the household.",
    );
  });

  it("does not render the invite row for a garbage /invite/ path", () => {
    // A crafted /invite/<non-token> (too short, wrong characters, extra
    // segments) is a cosmetic-only concern but we still want the row to
    // stay quiet so the "After you confirm..." copy only ever appears
    // when the user is actually mid-invite.
    const { rerender } = render(
      <SuccessScreen
        email="jane@example.com"
        returnTo="/invite/garbage"
        onSignUpAgain={() => {}}
      />,
    );
    expect(screen.queryByTestId("signup-success-invite-row")).toBeNull();

    rerender(
      <SuccessScreen
        email="jane@example.com"
        returnTo={`/invite/${VALID_INVITE_TOKEN}/extra`}
        onSignUpAgain={() => {}}
      />,
    );
    expect(screen.queryByTestId("signup-success-invite-row")).toBeNull();
  });
});

describe("SuccessScreen — resend cooldown", () => {
  it("disables the resend button and shows a countdown after clicking", async () => {
    render(
      <SuccessScreen email="jane@example.com" onSignUpAgain={() => {}} />,
    );
    const button = screen.getByTestId("signup-success-resend");
    expect(button).not.toBeDisabled();
    expect(button).toHaveTextContent("Send it again");

    // Submit the hidden form by clicking the submit-typed button.
    await act(async () => {
      fireEvent.click(button);
    });

    // Button is now disabled while the cooldown is live, and the label
    // flipped to "Send again in …s".
    expect(button).toBeDisabled();
    expect(button.textContent).toMatch(/^Send again in \d+s$/);
  });

  it("passes the email (and returnTo when set) through the form", async () => {
    render(
      <SuccessScreen
        email="jane@example.com"
        returnTo={`/invite/${VALID_INVITE_TOKEN}`}
        onSignUpAgain={() => {}}
      />,
    );
    const button = screen.getByTestId("signup-success-resend");
    await act(async () => {
      fireEvent.click(button);
    });
    const [, formData] = resendActionMock.mock.calls[0] ?? [];
    expect(formData.get("email")).toBe("jane@example.com");
    expect(formData.get("returnTo")).toBe(`/invite/${VALID_INVITE_TOKEN}`);
  });
});

describe("SuccessScreen — Sign up again", () => {
  it("calls onSignUpAgain when the text link is clicked", () => {
    const onSignUpAgain = vi.fn();
    render(
      <SuccessScreen
        email="jane@example.com"
        onSignUpAgain={onSignUpAgain}
      />,
    );
    const link = screen.getByTestId("signup-success-sign-up-again");
    fireEvent.click(link);
    expect(onSignUpAgain).toHaveBeenCalledTimes(1);
  });
});
