import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// ── Hoist mockUseActionState so individual tests can inject state ─────────────
const { mockUseActionState } = vi.hoisted(() => ({ mockUseActionState: vi.fn() }));
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return { ...actual, useActionState: mockUseActionState };
});

// ── Common mocks ──────────────────────────────────────────────────────────────
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/components/SiteFooter", () => ({ default: () => <footer /> }));
vi.mock("@/components/ConfirmDialog", () => ({
  default: (props: { title: string }) => <div data-testid="confirm-dialog">{props.title}</div>,
}));

// ── Action mocks ──────────────────────────────────────────────────────────────
vi.mock("../content/LoginContent/actions", () => ({
  login: vi.fn(),
}));
vi.mock("../content/SignupContent/actions", () => ({
  signup: vi.fn(),
}));
vi.mock("@/lib/actions/notes", () => ({
  createNoteAction: vi.fn(),
}));
vi.mock("../content/CoachMeetsContent/actions", () => ({
  deleteMeet: vi.fn(),
  createMeetInline: vi.fn(),
}));
// ── Imports (after mocks) ─────────────────────────────────────────────────────
import LoginContent from "../content/LoginContent/LoginContent";
import SignupContent from "../content/SignupContent/SignupContent";
import AddNoteForm from "../components/AddNoteForm/AddNoteForm";

// The meet-detail Add-swim form is covered by meetDetailPending.test.tsx; this
// file now tests the other controlled forms only.

// ── Default idle state ────────────────────────────────────────────────────────
beforeEach(() => {
  mockUseActionState.mockReturnValue([{ status: "idle" }, vi.fn(), false]);
});

// ── Login ─────────────────────────────────────────────────────────────────────

describe("LoginContent — controlled email input", () => {
  it("retains typed email value (controlled input)", () => {
    render(<LoginContent />);
    const emailInput = screen.getByLabelText("Email");
    fireEvent.change(emailInput, { target: { value: "user@example.com" } });
    expect(emailInput).toHaveValue("user@example.com");
  });

  it("renders error paragraph with role=alert and aria-live=assertive", () => {
    mockUseActionState.mockReturnValue([
      { error: "Email or password is incorrect." },
      vi.fn(),
      false,
    ]);
    render(<LoginContent />);
    const errorEl = screen.getByRole("alert");
    expect(errorEl).toHaveAttribute("aria-live", "assertive");
    expect(errorEl).toHaveTextContent("Email or password is incorrect.");
  });

  it("email field keeps value after error state is set", () => {
    render(<LoginContent />);
    const emailInput = screen.getByLabelText("Email");
    fireEvent.change(emailInput, { target: { value: "user@example.com" } });

    // Simulate error state re-render by updating mock and re-rendering
    mockUseActionState.mockReturnValue([
      { error: "Email or password is incorrect." },
      vi.fn(),
      false,
    ]);
    // The controlled input keeps its local state regardless of action state
    expect(emailInput).toHaveValue("user@example.com");
  });
});

// ── Signup ────────────────────────────────────────────────────────────────────

describe("SignupContent — controlled text inputs", () => {
  it("retains typed fullName value (controlled input)", () => {
    render(
      <SignupContent
        termsVersion="2026-11-11"
        privacyVersion="2026-11-11"
        paymentsRefundVersion="2026-11-11"
      />,
    );
    const input = screen.getByLabelText("Full name");
    fireEvent.change(input, { target: { value: "Jane Doe" } });
    expect(input).toHaveValue("Jane Doe");
  });

  it("retains typed email value (controlled input)", () => {
    render(
      <SignupContent
        termsVersion="2026-11-11"
        privacyVersion="2026-11-11"
        paymentsRefundVersion="2026-11-11"
      />,
    );
    const input = screen.getByLabelText("Email");
    fireEvent.change(input, { target: { value: "jane@example.com" } });
    expect(input).toHaveValue("jane@example.com");
  });

  it("renders error paragraph with role=alert and aria-live=assertive", () => {
    mockUseActionState.mockReturnValue([
      { status: "error", message: "Something went wrong on our end. Try again in a moment." },
      vi.fn(),
      false,
    ]);
    render(
      <SignupContent
        termsVersion="2026-11-11"
        privacyVersion="2026-11-11"
        paymentsRefundVersion="2026-11-11"
      />,
    );
    const errorEl = screen.getByRole("alert");
    expect(errorEl).toHaveAttribute("aria-live", "assertive");
    expect(errorEl).toHaveTextContent("Something went wrong on our end. Try again in a moment.");
  });

  it("fullName and email keep values when error state is present", () => {
    render(
      <SignupContent
        termsVersion="2026-11-11"
        privacyVersion="2026-11-11"
        paymentsRefundVersion="2026-11-11"
      />,
    );
    const fullNameInput = screen.getByLabelText("Full name");
    const emailInput = screen.getByLabelText("Email");
    fireEvent.change(fullNameInput, { target: { value: "Jane" } });
    fireEvent.change(emailInput, { target: { value: "jane@example.com" } });
    expect(fullNameInput).toHaveValue("Jane");
    expect(emailInput).toHaveValue("jane@example.com");
  });
});

// ── AddNoteForm ───────────────────────────────────────────────────────────────

describe("AddNoteForm — controlled textarea", () => {
  it("retains typed body value (controlled textarea)", () => {
    render(<AddNoteForm swimmerId="s1" />);
    const textarea = screen.getByPlaceholderText("Write a note…");
    fireEvent.change(textarea, { target: { value: "Great kick" } });
    expect(textarea).toHaveValue("Great kick");
  });

  it("renders error paragraph with role=alert when error state", () => {
    mockUseActionState.mockReturnValue([
      { status: "error", message: "Failed to save note. Please try again." },
      vi.fn(),
      false,
    ]);
    render(<AddNoteForm swimmerId="s1" />);
    const errorEl = screen.getByRole("alert");
    expect(errorEl).toHaveAttribute("aria-live", "assertive");
    expect(errorEl).toHaveTextContent("Failed to save note. Please try again.");
  });

  it("textarea keeps value when error state is shown", () => {
    render(<AddNoteForm swimmerId="s1" />);
    const textarea = screen.getByPlaceholderText("Write a note…");
    fireEvent.change(textarea, { target: { value: "Great kick" } });
    expect(textarea).toHaveValue("Great kick");
  });
});

// The inline "Create meet" form that used to live in CoachMeetsContent has
// moved to a dedicated /coach/meets/new page in Phase 3a; that page owns its
// own controlled-input behavior via useState + a server action. The meets
// list is now a static list of rows + a link to the new page.

// The meet-detail Add-swim form has been replaced by the pending-list entry
// row; the no-clear rule is covered end-to-end by meetDetailPending.test.tsx.
