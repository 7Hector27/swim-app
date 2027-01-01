// UI tests for the restyled Add swimmer page. The server action is
// mocked so the "Add swimmer" submit resolves inline; the tests cover
// the client-side gating rules from the brief:
//
//   * every required field must be filled before the submit enables,
//     and the helper line "Fill in the required fields to continue."
//     shows while it's disabled,
//   * the leaderboard explanation is always shown and the answer starts at
//     No; picking "Yes" reveals the consent checkbox,
//   * the consent checkbox gates submit when "Yes" is picked,
//   * picking "No" submits without touching the consent box,
//   * Cancel is a link back to /dashboard.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Club } from "@swim-app/shared";

const { mockAddSwimmer } = vi.hoisted(() => ({ mockAddSwimmer: vi.fn() }));

vi.mock("@/content/AddSwimmerContent/actions", () => ({
  addSwimmer: mockAddSwimmer,
}));

import AddSwimmerContent from "../content/AddSwimmerContent/AddSwimmerContent";

const CLUBS: Club[] = [
  {
    id: "club-1",
    name: "Seal Beach Swim Club",
    isActive: true,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
  },
];

function fillAbout() {
  fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Lily" } });
  fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Carbajal" } });
  fireEvent.change(screen.getByLabelText("Date of birth"), {
    target: { value: "2020-04-01" },
  });
  fireEvent.click(screen.getByRole("radio", { name: "Female" }));
}

function pickClubNo() {
  // The club Yes/No group's legend is used as the control's visible label.
  const noRadios = screen.getAllByRole("radio", { name: "No" });
  // First "No" is Swim club; the Privacy card's No appears after.
  fireEvent.click(noRadios[0]!);
}

function pickPublic(choice: "Yes" | "No") {
  // Privacy Yes/No is the second occurrence of each label in reading order.
  const radios = screen.getAllByRole("radio", { name: choice });
  fireEvent.click(radios[radios.length - 1]!);
}

beforeEach(() => {
  mockAddSwimmer.mockReset();
  mockAddSwimmer.mockResolvedValue({ status: "idle" });
});

describe("AddSwimmerContent — disabled gate", () => {
  it("submit is disabled with the helper line until every required field is filled", () => {
    render(<AddSwimmerContent clubs={CLUBS} canShowPublicly />);
    const submit = screen.getByRole("button", { name: "Add swimmer" });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Fill in the required fields to continue\./)).toBeInTheDocument();

    fillAbout();
    pickClubNo();

    expect((submit as HTMLButtonElement).disabled).toBe(false);
    expect(
      screen.queryByText(/Fill in the required fields to continue\./),
    ).not.toBeInTheDocument();
  });

  it("stays disabled when the Privacy choice is 'Yes' but the consent box isn't checked", () => {
    render(<AddSwimmerContent clubs={CLUBS} canShowPublicly />);
    fillAbout();
    pickClubNo();
    pickPublic("Yes");

    const submit = screen.getByRole("button", { name: "Add swimmer" });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
  });

  it("enables when the consent checkbox is ticked with Privacy = Yes", () => {
    render(<AddSwimmerContent clubs={CLUBS} canShowPublicly />);
    fillAbout();
    pickClubNo();
    pickPublic("Yes");
    const consent = screen.getByRole("checkbox", {
      name: /parent or guardian and I agree to show her on public leaderboards/i,
    });
    fireEvent.click(consent);

    const submit = screen.getByRole("button", { name: "Add swimmer" });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("AddSwimmerContent — Privacy toggle", () => {
  it("starts at No, with the explanation shown and no checkbox", () => {
    render(<AddSwimmerContent clubs={CLUBS} canShowPublicly />);
    const group = screen.getByRole("group", { name: "Show on public leaderboards?" });
    expect(within(group).getByRole("radio", { name: "No" })).toBeChecked();
    expect(within(group).getByText(/Anyone can see a first name and last initial/)).toBeVisible();
    expect(within(group).getByText(/stay private/)).toBeVisible();
    expect(within(group).getByText(/You can turn this off anytime/)).toBeVisible();
    expect(screen.queryByText("Preview")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("shows the checkbox only while Yes is picked, and clears it on No", () => {
    render(<AddSwimmerContent clubs={CLUBS} canShowPublicly />);
    pickPublic("Yes");
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByText(/Anyone can see/)).toBeVisible();

    pickPublic("No");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByText(/Anyone can see/)).toBeVisible();

    pickPublic("Yes");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  });

  it("falls back to 'your swimmer' in the consent sentence before a name is typed", () => {
    render(<AddSwimmerContent clubs={CLUBS} canShowPublicly />);
    // Skip the About fields; still pick the Privacy Yes directly.
    pickPublic("Yes");
    // &rsquo; is rendered as \u2019; match across text nodes via the
    // checkbox's wrapping <label> textContent.
    const label = screen.getByRole("checkbox").closest("label")!;
    expect(label.textContent).toContain("your swimmer\u2019s parent or guardian");
  });
});

describe("AddSwimmerContent — submit", () => {
  it("submits No without a consent field when the question is left alone", async () => {
    render(<AddSwimmerContent clubs={CLUBS} canShowPublicly />);
    fillAbout();
    pickClubNo();
    fireEvent.click(screen.getByRole("button", { name: "Add swimmer" }));
    await waitFor(() => expect(mockAddSwimmer).toHaveBeenCalled());
    const lastCall = mockAddSwimmer.mock.calls[mockAddSwimmer.mock.calls.length - 1]!;
    const formData = lastCall[1] as FormData;
    expect(formData.get("firstName")).toBe("Lily");
    expect(formData.get("lastName")).toBe("Carbajal");
    expect(formData.get("sex")).toBe("female");
    expect(formData.get("isPublic")).toBe("no");
    // Current API doesn't accept consentAcknowledged on create — we
    // explicitly don't send it to keep the schema strict.
    expect(formData.get("consentAcknowledged")).toBeNull();
    // Clubs payload for "No" is an empty array.
    expect(formData.get("clubsJson")).toBe("[]");
  });

  it("submits with Privacy = Yes once consent is ticked, carrying consentAcknowledged=true", async () => {
    render(<AddSwimmerContent clubs={CLUBS} canShowPublicly />);
    fillAbout();
    pickClubNo();
    pickPublic("Yes");
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /parent or guardian and I agree to show her on public leaderboards/i,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Add swimmer" }));
    await waitFor(() => expect(mockAddSwimmer).toHaveBeenCalled());
    const lastCall = mockAddSwimmer.mock.calls[mockAddSwimmer.mock.calls.length - 1]!;
    const formData = lastCall[1] as FormData;
    expect(formData.get("isPublic")).toBe("yes");
    expect(formData.get("consentAcknowledged")).toBe("true");
  });
});

describe("AddSwimmerContent — after an error", () => {
  it("keeps every choice and focuses the field to fix", async () => {
    mockAddSwimmer.mockResolvedValue({
      status: "field_errors",
      errors: { birthDate: "Birth date must be in the past" },
    });
    render(<AddSwimmerContent clubs={CLUBS} canShowPublicly />);
    fillAbout();
    pickClubNo();
    pickPublic("No");
    fireEvent.click(screen.getByRole("button", { name: "Add swimmer" }));

    await waitFor(() => expect(screen.getByLabelText("Date of birth")).toHaveFocus());
    expect(screen.getByLabelText("Date of birth")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("First name")).toHaveValue("Lily");
    expect(screen.getByRole("radio", { name: "Female" })).toBeChecked();
    for (const radio of screen.getAllByRole("radio", { name: "No" })) expect(radio).toBeChecked();
  });
});

describe("AddSwimmerContent — manager", () => {
  it("explains that only the owner can turn on leaderboards, and submits No", async () => {
    render(<AddSwimmerContent clubs={CLUBS} canShowPublicly={false} />);
    expect(screen.getByText(/Only the household owner can turn that on/)).toBeInTheDocument();
    fillAbout();
    pickClubNo();
    fireEvent.click(screen.getByRole("button", { name: "Add swimmer" }));
    await waitFor(() => expect(mockAddSwimmer).toHaveBeenCalled());
    expect((mockAddSwimmer.mock.calls[0]![1] as FormData).get("isPublic")).toBe("no");
  });
});

describe("AddSwimmerContent — Cancel", () => {
  it("is a link back to /dashboard", () => {
    render(<AddSwimmerContent clubs={CLUBS} canShowPublicly />);
    const cancel = screen.getByRole("link", { name: "Cancel" });
    expect(cancel).toHaveAttribute("href", "/dashboard");
  });
});
