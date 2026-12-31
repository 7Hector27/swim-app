// UI tests for the Edit swimmer page's privacy card. Covers the full
// hidden → confirm → visible → remove cycle plus the two accessibility
// contracts the brief calls out: the inline confirm box uses a plain
// <div role="region" aria-labelledby>, focus moves to its heading when
// it opens, and Cancel returns focus to the "Show on leaderboards"
// trigger button.
//
// The `toggleSwimmerPublic` server action is mocked so the Show button
// resolves inline; we assert on the FormData it would have submitted,
// which is where the consent record ("consentAcknowledged=true") rides
// to the API in the real flow.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ParentSwimmer } from "@swim-app/shared";

const { mockToggle } = vi.hoisted(() => ({ mockToggle: vi.fn() }));

vi.mock("@/content/EditSwimmerContent/actions", () => ({
  toggleSwimmerPublic: mockToggle,
}));

import LeaderboardCard from "../content/EditSwimmerContent/LeaderboardCard";

function makeSwimmer(overrides: Partial<ParentSwimmer> = {}): ParentSwimmer {
  return {
    id: "aaaa0000-0000-0000-0000-000000000001",
    firstName: "Lily",
    lastName: "Carbajal",
    birthDate: "2020-04-01",
    sex: "female",
    isPublic: false,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    clubs: [],
    currentLeagues: [],
    ...overrides,
  };
}

beforeEach(() => {
  mockToggle.mockReset();
  // Default: server action resolves successfully. Individual tests can
  // override to simulate errors.
  mockToggle.mockResolvedValue({ status: "idle" });
});

describe("LeaderboardCard — hidden state", () => {
  it("shows the Hidden pill, the preview marked 'Preview', and the Show trigger", () => {
    render(
      <LeaderboardCard
        swimmer={makeSwimmer({ isPublic: false })}
        age={5}
        colorIndex={0}
        householdRole="owner"
      />,
    );
    expect(screen.getByText("Hidden")).toBeInTheDocument();
    expect(screen.getByText("Preview")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show on leaderboards" })).toBeInTheDocument();
    // The outer <section> is a landmark region named "Public
    // leaderboards" — not what we're asking about here. We care that
    // the inline confirm region (named "Show Lily…?") isn't open yet.
    expect(
      screen.queryByRole("region", { name: /Show Lily on public leaderboards\?/i }),
    ).not.toBeInTheDocument();
  });

  it("uses pronouns from the swimmer's sex in the helper copy", () => {
    render(
      <LeaderboardCard
        swimmer={makeSwimmer({ sex: "male", firstName: "Owen" })}
        age={5}
        colorIndex={1}
        householdRole="owner"
      />,
    );
    // Male pronouns in the hidden helper: "show his best meet times
    // next to swimmers his age."
    expect(screen.getByText(/show his best meet times next to swimmers his age/i)).toBeInTheDocument();
  });

  it("falls back to they / their when sex is null", () => {
    render(
      <LeaderboardCard
        swimmer={makeSwimmer({ sex: null as unknown as "female" })}
        age={7}
        colorIndex={0}
        householdRole="owner"
      />,
    );
    expect(screen.getByText(/show their best meet times next to swimmers their age/i)).toBeInTheDocument();
  });

  it("does not render a Show trigger when the viewer isn't the owner", () => {
    render(
      <LeaderboardCard
        swimmer={makeSwimmer({ isPublic: false })}
        age={5}
        colorIndex={0}
        householdRole="manager"
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Show on leaderboards" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Only the household owner can show/i)).toBeInTheDocument();
  });
});

describe("LeaderboardCard — hidden → confirm → visible", () => {
  it("opens an aria-labelledby region whose label is the confirm heading", () => {
    render(
      <LeaderboardCard
        swimmer={makeSwimmer({ isPublic: false })}
        age={5}
        colorIndex={0}
        householdRole="owner"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show on leaderboards" }));
    const region = screen.getByRole("region", {
      name: /Show Lily on public leaderboards\?/i,
    });
    expect(region).toBeInTheDocument();
    // Labelledby points at the heading, not a sibling paragraph.
    const labelledBy = region.getAttribute("aria-labelledby");
    expect(labelledBy).toBeTruthy();
    const heading = document.getElementById(labelledBy!);
    expect(heading?.tagName).toBe("H3");
    expect(heading?.textContent).toMatch(/Show Lily on public leaderboards\?/i);
  });

  it("moves focus to the confirm heading when the box opens", async () => {
    render(
      <LeaderboardCard
        swimmer={makeSwimmer({ isPublic: false })}
        age={5}
        colorIndex={0}
        householdRole="owner"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show on leaderboards" }));
    const heading = await screen.findByRole("heading", {
      name: /Show Lily on public leaderboards\?/i,
    });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it("keeps the Show submit button disabled until the consent checkbox is ticked", () => {
    render(
      <LeaderboardCard
        swimmer={makeSwimmer({ isPublic: false })}
        age={5}
        colorIndex={0}
        householdRole="owner"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show on leaderboards" }));
    const showButton = screen.getByRole("button", { name: /^Show Lily$/ });
    expect((showButton as HTMLButtonElement).disabled).toBe(true);
    const checkbox = screen.getByRole("checkbox", {
      name: /parent or guardian and I agree to show her on public leaderboards/i,
    });
    fireEvent.click(checkbox);
    expect((showButton as HTMLButtonElement).disabled).toBe(false);
  });

  it("submits consentAcknowledged=true on the server action when Show is clicked", async () => {
    render(
      <LeaderboardCard
        swimmer={makeSwimmer({ isPublic: false })}
        age={5}
        colorIndex={0}
        householdRole="owner"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show on leaderboards" }));
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /parent or guardian and I agree to show her on public leaderboards/i,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Show Lily$/ }));
    await waitFor(() => expect(mockToggle).toHaveBeenCalled());
    // Action is bound to (swimmerId, true, …) so the third/fourth arg
    // is the FormData we care about.
    const lastCall = mockToggle.mock.calls[mockToggle.mock.calls.length - 1]!;
    // The real toggleSwimmerPublic is `(swimmerId, isPublic, prev, formData)`.
    // The component binds the first two args via useMemo before handing
    // the result to useActionState, so the mock still receives all four
    // positional arguments with formData at index 3.
    const formData = lastCall[3] as FormData;
    expect(formData.get("consentAcknowledged")).toBe("true");
  });
});

describe("LeaderboardCard — cancel", () => {
  it("collapses the confirm box and returns focus to the Show trigger", async () => {
    render(
      <LeaderboardCard
        swimmer={makeSwimmer({ isPublic: false })}
        age={5}
        colorIndex={0}
        householdRole="owner"
      />,
    );
    const trigger = screen.getByRole("button", { name: "Show on leaderboards" });
    fireEvent.click(trigger);
    expect(
      screen.getByRole("region", { name: /Show Lily on public leaderboards\?/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("region", { name: /Show Lily on public leaderboards\?/i }),
      ).not.toBeInTheDocument(),
    );
    // Trigger is back and focused.
    const triggerAfter = await screen.findByRole("button", {
      name: "Show on leaderboards",
    });
    await waitFor(() => expect(document.activeElement).toBe(triggerAfter));
  });

  it("resets the consent checkbox when the box is cancelled and reopened", () => {
    render(
      <LeaderboardCard
        swimmer={makeSwimmer({ isPublic: false })}
        age={5}
        colorIndex={0}
        householdRole="owner"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Show on leaderboards" }));
    const checkbox1 = screen.getByRole("checkbox") as HTMLInputElement;
    fireEvent.click(checkbox1);
    expect(checkbox1.checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Show on leaderboards" }));
    const checkbox2 = screen.getByRole("checkbox") as HTMLInputElement;
    expect(checkbox2.checked).toBe(false);
  });
});

describe("LeaderboardCard — after visibility changes", () => {
  it("closes the confirm box and clears the consent tick, so it is asked again", async () => {
    const card = (isPublic: boolean) => (
      <LeaderboardCard
        swimmer={makeSwimmer({ isPublic })}
        age={5}
        colorIndex={0}
        householdRole="owner"
      />
    );
    const { rerender } = render(card(false));
    fireEvent.click(screen.getByRole("button", { name: "Show on leaderboards" }));
    fireEvent.click(screen.getByRole("checkbox"));

    rerender(card(true));
    expect(screen.getByText("Lily is now on public leaderboards.")).toHaveFocus();

    rerender(card(false));
    expect(screen.getByText("Lily is off public leaderboards.")).toHaveFocus();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show on leaderboards" }));
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  });
});

describe("LeaderboardCard — visible state", () => {
  it("shows the Visible pill, the preview marked 'How it shows', and the Remove button", () => {
    render(
      <LeaderboardCard
        swimmer={makeSwimmer({ isPublic: true })}
        age={5}
        colorIndex={0}
        householdRole="owner"
      />,
    );
    expect(screen.getByText("Visible")).toBeInTheDocument();
    expect(screen.getByText("How it shows")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Remove from leaderboards/i }),
    ).toBeInTheDocument();
  });

  it("submits a remove with no consentAcknowledged field", async () => {
    render(
      <LeaderboardCard
        swimmer={makeSwimmer({ isPublic: true })}
        age={5}
        colorIndex={0}
        householdRole="owner"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Remove from leaderboards/i }));
    await waitFor(() => expect(mockToggle).toHaveBeenCalled());
    const lastCall = mockToggle.mock.calls[mockToggle.mock.calls.length - 1]!;
    const formData = lastCall[3] as FormData;
    expect(formData.get("consentAcknowledged")).toBeNull();
    // Second positional arg is the bound isPublic flag — proves this is
    // the Remove action, not the Show-with-consent action.
    expect(lastCall[1]).toBe(false);
  });
});
