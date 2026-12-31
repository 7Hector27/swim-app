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

vi.mock("../content/InviteContent/actions", () => ({
  acceptInviteAction: vi.fn(),
}));

import InviteContent from "../content/InviteContent/InviteContent";

const TOKEN = "testtokenxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx1";

let mockFormAction: ReturnType<typeof vi.fn>;

beforeEach(() => {
  mockFormAction = vi.fn();
  mockUseActionState.mockReturnValue([{ status: "idle" }, mockFormAction, false]);
});

describe("InviteContent — signed-in, valid invite", () => {
  const BASE_PROPS = {
    status: "pending" as const,
    householdName: "Aldo household",
    token: TOKEN,
    isSignedIn: true,
  };

  it("renders the hero, household block, and Viewer role explainer", () => {
    render(<InviteContent {...BASE_PROPS} />);
    expect(
      screen.getByRole("heading", { name: "You're invited." }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Join to follow lessons and progress together."),
    ).toBeInTheDocument();
    expect(screen.getByText("HOUSEHOLD")).toBeInTheDocument();
    expect(screen.getByText("Aldo household")).toBeInTheDocument();
    expect(screen.getByText("Viewer")).toBeInTheDocument();
    expect(
      screen.getByText("See swimmers, lessons, times and progress"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Book lessons or change anything"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("The owner can change your role later."),
    ).toBeInTheDocument();
    expect(screen.getByText("Your current household will be closed.")).toBeInTheDocument();
  });

  it("never doubles the word 'household' in the Join button title", () => {
    render(<InviteContent {...BASE_PROPS} />);
    const button = screen.getByRole("button", { name: /^Join/ });
    // Exact label should be the stored name without any suffix.
    expect(button).toHaveTextContent("Join Aldo household");
    expect(button.textContent).not.toMatch(/household household/i);

    // And the household card itself must not duplicate the word either.
    const householdLine = screen.getByText("Aldo household");
    expect(householdLine.textContent).toBe("Aldo household");
  });

  it("works with a household name that does not contain the word 'household'", () => {
    render(<InviteContent {...BASE_PROPS} householdName="Rivera" />);
    expect(
      screen.getByRole("button", { name: "Join Rivera" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Rivera")).toBeInTheDocument();
  });

  it("'Not now' link points at /dashboard", () => {
    render(<InviteContent {...BASE_PROPS} />);
    expect(screen.getByRole("link", { name: "Not now" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });

  it("submits the Join form through the accept action", () => {
    render(<InviteContent {...BASE_PROPS} />);
    const form = screen.getByRole("button", { name: /^Join/ }).closest("form")!;
    fireEvent.submit(form);
    expect(mockFormAction).toHaveBeenCalledTimes(1);
  });

  it("surfaces a non-already_member server error as a form-level alert", () => {
    mockUseActionState.mockReturnValue([
      { status: "error", error: "Something went wrong.", code: "unknown" },
      mockFormAction,
      false,
    ]);
    render(<InviteContent {...BASE_PROPS} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong.");
  });
});

describe("InviteContent — signed-in, already a member", () => {
  it("flips to the 'already a member' view when the action returns code='already_member'", () => {
    mockUseActionState.mockReturnValue([
      {
        status: "error",
        error: "You're already a member of this household.",
        code: "already_member",
      },
      mockFormAction,
      false,
    ]);
    render(
      <InviteContent
        status="pending"
        householdName="Aldo household"
        token={TOKEN}
        isSignedIn
      />,
    );
    expect(
      screen.getByText("You're already a member of Aldo household."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to my dashboard" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
    // Join button is gone.
    expect(screen.queryByRole("button", { name: /^Join/ })).not.toBeInTheDocument();
  });
});

describe("InviteContent — signed-out, valid invite", () => {
  const BASE_PROPS = {
    status: "pending" as const,
    householdName: "Aldo household",
    token: TOKEN,
    isSignedIn: false,
  };

  it("shows Create account / Log in both with returnTo=/invite/<token>", () => {
    render(<InviteContent {...BASE_PROPS} />);
    const expectedReturnTo = `%2Finvite%2F${TOKEN}`;
    expect(screen.getByRole("link", { name: "Create account" })).toHaveAttribute(
      "href",
      `/signup?returnTo=${expectedReturnTo}`,
    );
    expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute(
      "href",
      `/login?returnTo=${expectedReturnTo}`,
    );
    expect(
      screen.getByText(
        "Create an account or log in to join. You'll come right back here.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Aldo household")).toBeInTheDocument();
    // No Join button or role explainer on the signed-out variant.
    expect(screen.queryByRole("button", { name: /^Join/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Viewer")).not.toBeInTheDocument();
  });
});

describe("InviteContent — expired / revoked / used / not_found", () => {
  it.each([
    ["expired"],
    ["revoked"],
    ["accepted"],
    ["not_found"],
  ] as const)(
    "shows the 'invite expired' state and never reveals the household name (status=%s)",
    (status) => {
      render(
        <InviteContent
          status={status}
          householdName="Aldo household"
          token={TOKEN}
          isSignedIn
        />,
      );
      expect(
        screen.getByRole("heading", { name: "Invite unavailable." }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "This invite can't be used." }),
      ).toBeInTheDocument();
      // Household name must never leak on an invalid-token view.
      expect(screen.queryByText("Aldo household")).not.toBeInTheDocument();
      expect(screen.queryByText("HOUSEHOLD")).not.toBeInTheDocument();
    },
  );

  it("shows 'Go to my dashboard' when signed in", () => {
    render(
      <InviteContent
        status="expired"
        householdName=""
        token={TOKEN}
        isSignedIn
      />,
    );
    expect(screen.getByRole("link", { name: "Go to my dashboard" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });

  it("shows 'Back to home' when signed out", () => {
    render(
      <InviteContent
        status="not_found"
        householdName=""
        token={TOKEN}
        isSignedIn={false}
      />,
    );
    expect(screen.getByRole("link", { name: "Back to home" })).toHaveAttribute(
      "href",
      "/",
    );
  });
});
