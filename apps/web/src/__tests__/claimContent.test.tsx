import { vi, describe, it, expect, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ClaimPreviewResponse } from "@swim-app/shared";

const { mockUseActionState } = vi.hoisted(() => ({
  mockUseActionState: vi.fn(),
}));
vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react");
  return { ...actual, useActionState: mockUseActionState };
});

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("../content/ClaimContent/actions", () => ({
  acceptClaimAction: vi.fn(),
}));

import ClaimContent from "../content/ClaimContent/ClaimContent";

const TOKEN = "testtokenxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx1";

const PENDING_PREVIEW: ClaimPreviewResponse = {
  status: "pending",
  swimmerFirstName: "Frankie",
  birthMonthYear: "2021-02",
  coachFirstName: "Jason",
};

let mockFormAction: ReturnType<typeof vi.fn>;

beforeEach(() => {
  mockFormAction = vi.fn();
  mockUseActionState.mockReturnValue([{ status: "idle" }, mockFormAction, false]);
});

describe("ClaimContent — pending, owner", () => {
  const BASE_PROPS = {
    status: "pending" as const,
    preview: PENDING_PREVIEW,
    token: TOKEN,
    isSignedIn: true,
    householdRole: "owner" as const,
  };

  it("renders the hero, swimmer block, birth month and carry-over list", () => {
    render(<ClaimContent {...BASE_PROPS} />);
    expect(
      screen.getByRole("heading", { name: "Add Frankie to your family." }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Coach Jason started tracking Frankie. Accept to see everything in your account.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("SWIMMER")).toBeInTheDocument();
    expect(screen.getByText("Born February 2021")).toBeInTheDocument();
    expect(screen.getByText("Comes with Frankie")).toBeInTheDocument();
    expect(screen.getByText("Skills and evaluations")).toBeInTheDocument();
    // Coach notes are never shown to parents, so the page must not offer them.
    expect(screen.queryByText(/notes/)).not.toBeInTheDocument();
    expect(screen.getByText("Meet times")).toBeInTheDocument();
  });

  it("Accept button is disabled until the guardian checkbox is checked", () => {
    render(<ClaimContent {...BASE_PROPS} />);
    const button = screen.getByRole("button", { name: "Accept and add Frankie" });
    expect(button).toBeDisabled();

    const checkbox = screen.getByRole("checkbox", {
      name: /parent or legal guardian/i,
    });
    fireEvent.click(checkbox);

    expect(button).toBeEnabled();
  });

  it("starts with leaderboards off, the explanation shown and no consent box", () => {
    render(<ClaimContent {...BASE_PROPS} />);
    expect(screen.getByRole("switch", { name: /Public leaderboards/i })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByText("Off. You can turn this on later.")).toBeInTheDocument();
    expect(screen.getByText(/Anyone can see a first name and last initial/)).toBeInTheDocument();
    expect(screen.getByText(/stay private/)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /public leaderboards/ })).toBeNull();
  });

  it("needs its own tick when leaderboards are turned on", () => {
    render(<ClaimContent {...BASE_PROPS} />);
    const accept = screen.getByRole("button", { name: "Accept and add Frankie" });
    const switchEl = screen.getByRole("switch", { name: /Public leaderboards/i });
    fireEvent.click(screen.getByRole("checkbox", { name: /parent or legal guardian/i }));
    fireEvent.click(switchEl);
    expect(screen.getByText("On. Tick the box below to agree.")).toBeInTheDocument();
    expect(accept).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: /agree to show them on public/ }));
    expect(screen.getByText("On. Frankie can show up.")).toBeInTheDocument();
    expect(accept).toBeEnabled();
    fireEvent.click(accept);
    const formData = mockFormAction.mock.calls[0]![0] as FormData;
    expect(formData.get("makePublic")).toBe("on");
    expect(formData.get("consentAcknowledged")).toBe("true");
  });

  it("drops the tick when leaderboards are turned off again", () => {
    render(<ClaimContent {...BASE_PROPS} />);
    const switchEl = screen.getByRole("switch", { name: /Public leaderboards/i });
    fireEvent.click(screen.getByRole("checkbox", { name: /parent or legal guardian/i }));
    fireEvent.click(switchEl);
    fireEvent.click(screen.getByRole("checkbox", { name: /agree to show them on public/ }));
    fireEvent.click(switchEl);

    fireEvent.click(screen.getByRole("button", { name: "Accept and add Frankie" }));
    const formData = mockFormAction.mock.calls[0]![0] as FormData;
    expect(formData.get("makePublic")).toBeNull();
    expect(formData.get("consentAcknowledged")).toBeNull();

    fireEvent.click(switchEl);
    expect(screen.getByRole("checkbox", { name: /agree to show them on public/ })).not.toBeChecked();
  });

  it("'Not now' link points at /dashboard", () => {
    render(<ClaimContent {...BASE_PROPS} />);
    expect(screen.getByRole("link", { name: "Not now" })).toHaveAttribute(
      "href",
      "/dashboard",
    );
  });

  it("surfaces a server error inline above the Accept button", () => {
    mockUseActionState.mockReturnValue([
      { status: "error", error: "Something went wrong.", code: "unknown" },
      mockFormAction,
      false,
    ]);
    render(<ClaimContent {...BASE_PROPS} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong.");
  });
});

describe("ClaimContent — pending, manager", () => {
  it("shows the manager note and no public-leaderboards switch", () => {
    render(
      <ClaimContent
        status="pending"
        preview={PENDING_PREVIEW}
        token={TOKEN}
        isSignedIn
        householdRole="manager"
      />,
    );
    expect(
      screen.getByText(
        /Frankie stays off public leaderboards\. The household owner can turn that on later\./,
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: /Public leaderboards/i }),
    ).toBeNull();
  });
});

describe("ClaimContent — pending, viewer", () => {
  it("explains that viewers can't accept instead of showing the form", () => {
    render(
      <ClaimContent
        status="pending"
        preview={PENDING_PREVIEW}
        token={TOKEN}
        isSignedIn
        householdRole="viewer"
      />,
    );
    expect(screen.getByText(/You're a viewer in your household/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Accept/ })).toBeNull();
    expect(
      screen.queryByRole("switch", { name: /Public leaderboards/i }),
    ).toBeNull();
    expect(
      screen.queryByText(/stays off public leaderboards/i),
    ).toBeNull();
  });
});

describe("ClaimContent — pending, fallback copy", () => {
  it("falls back to 'this swimmer' and 'Your coach' when the preview is empty", () => {
    render(
      <ClaimContent
        status="pending"
        preview={{
          status: "pending",
          swimmerFirstName: null,
          birthMonthYear: null,
          coachFirstName: null,
        }}
        token={TOKEN}
        isSignedIn
        householdRole="owner"
      />,
    );
    expect(
      screen.getByRole("heading", {
        name: "Add this swimmer to your family.",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Your coach started tracking this swimmer. Accept to see everything in your account.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Born /)).toBeNull();
  });
});

describe("ClaimContent — expired / revoked / accepted / not_found", () => {
  const PREVIEW_EXPIRED = {
    status: "expired" as const,
    swimmerFirstName: "Frankie",
    birthMonthYear: "2021-02",
    coachFirstName: "Jason",
  };
  const PREVIEW_REVOKED = { ...PREVIEW_EXPIRED, status: "revoked" as const };
  const PREVIEW_ACCEPTED = { ...PREVIEW_EXPIRED, status: "accepted" as const };

  it.each([
    ["expired", PREVIEW_EXPIRED],
    ["revoked", PREVIEW_REVOKED],
    ["accepted", PREVIEW_ACCEPTED],
  ] as const)(
    "shows the unavailable state and never reveals swimmer or coach details (status=%s)",
    (_status, preview) => {
      render(
        <ClaimContent
          status={preview.status}
          preview={preview}
          token={TOKEN}
          isSignedIn
          householdRole="owner"
        />,
      );
      expect(
        screen.getByRole("heading", { name: "Link unavailable." }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "This link can't be used." }),
      ).toBeInTheDocument();
      // Swimmer details must never leak on an unavailable-token view.
      expect(screen.queryByText("SWIMMER")).toBeNull();
      expect(screen.queryByText("Frankie")).toBeNull();
      expect(screen.queryByText(/Born /)).toBeNull();
      expect(screen.queryByText(/Comes with /)).toBeNull();
      // Coach name must stay out of the unavailable copy too so the
      // wording never reveals whether the token was ever valid.
      expect(screen.queryByText(/Coach Jason/)).toBeNull();
      expect(
        screen.getByText("Ask your coach to send a new one."),
      ).toBeInTheDocument();
    },
  );

  it("not_found renders the same generic unavailable copy", () => {
    render(<ClaimContent status="not_found" token={TOKEN} isSignedIn />);
    expect(
      screen.getByRole("heading", { name: "Link unavailable." }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Ask your coach to send a new one."),
    ).toBeInTheDocument();
    expect(screen.queryByText("SWIMMER")).toBeNull();
  });

  it("shows 'Go to my dashboard' when signed in", () => {
    render(<ClaimContent status="not_found" token={TOKEN} isSignedIn />);
    expect(
      screen.getByRole("link", { name: "Go to my dashboard" }),
    ).toHaveAttribute("href", "/dashboard");
  });

  it("shows 'Back to home' linking to / when signed out", () => {
    render(<ClaimContent status="not_found" token={TOKEN} isSignedIn={false} />);
    expect(
      screen.getByRole("link", { name: "Back to home" }),
    ).toHaveAttribute("href", "/");
  });
});
