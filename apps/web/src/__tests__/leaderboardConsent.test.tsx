// Shared 3-bullet + checkbox primitive used by the Edit swimmer page's
// confirm box and the Add swimmer page's Privacy card. The tests pin
// three contracts:
//   1. Pronouns come from swimmer.sex and fall back to they/them/their.
//   2. The quoted preview falls back to "your swimmer" before the
//      parent has typed a first name, and drops the trailing initial
//      segment when no last name is present.
//   3. onChange fires on the real <input type="checkbox">, so a form
//      submission upstream can read `formData.get(...)` directly.

import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";

import LeaderboardConsent from "../components/LeaderboardConsent";

function Harness({
  firstName = "Lily",
  lastName = "Carbajal",
  sex = "female" as "female" | "male" | null | undefined,
  initialChecked = false,
  onChange,
}: {
  firstName?: string;
  lastName?: string;
  sex?: "female" | "male" | null | undefined;
  initialChecked?: boolean;
  onChange?: (next: boolean) => void;
}) {
  const [checked, setChecked] = useState(initialChecked);
  return (
    <LeaderboardConsent
      firstName={firstName}
      lastName={lastName}
      sex={sex}
      checked={checked}
      onChange={(next) => {
        setChecked(next);
        onChange?.(next);
      }}
    />
  );
}

describe("LeaderboardConsent — pronouns", () => {
  it("uses she / her / her for a female swimmer", () => {
    render(<Harness sex="female" />);
    expect(screen.getByText(/her age group and her meet times/i)).toBeInTheDocument();
    expect(screen.getByText(/Her full name, birthday/i)).toBeInTheDocument();
    expect(screen.getByText(/You can remove her anytime/i)).toBeInTheDocument();
    expect(
      screen.getByText(/parent or guardian and I agree to show her on public leaderboards/i),
    ).toBeInTheDocument();
  });

  it("uses he / him / his for a male swimmer", () => {
    render(<Harness sex="male" firstName="Owen" lastName="Perez" />);
    expect(screen.getByText(/his age group and his meet times/i)).toBeInTheDocument();
    expect(screen.getByText(/His full name, birthday/i)).toBeInTheDocument();
    expect(screen.getByText(/You can remove him anytime/i)).toBeInTheDocument();
  });

  it("falls back to they / them / their when sex is null or undefined", () => {
    render(<Harness sex={null} firstName="Avery" lastName="Doe" />);
    expect(screen.getByText(/their age group and their meet times/i)).toBeInTheDocument();
    expect(screen.getByText(/Their full name, birthday/i)).toBeInTheDocument();
    expect(screen.getByText(/You can remove them anytime/i)).toBeInTheDocument();
  });
});

describe("LeaderboardConsent — name fallbacks", () => {
  it("renders 'your swimmer' and omits the last initial when no name is typed yet", () => {
    render(<Harness firstName="" lastName="" />);
    const bullets = screen.getByRole("list").textContent ?? "";
    // Quoted preview falls back to "your swimmer" — no stray space or
    // dangling period. Match across the curly-quote glyphs the
    // component emits via &ldquo; / &rdquo;.
    expect(bullets).toContain("\u201Cyour swimmer\u201D");
    expect(screen.getByRole("checkbox").closest("label")?.textContent).toContain(
      "your swimmer\u2019s parent or guardian",
    );
  });

  it("drops the last initial when only the first name is typed", () => {
    render(<Harness firstName="Lily" lastName="" />);
    const bullets = screen.getByRole("list").textContent ?? "";
    expect(bullets).toContain("\u201CLily\u201D");
    expect(bullets).not.toContain("Lily .");
  });

  it("renders '<First> <L>.' when both parts are typed", () => {
    render(<Harness firstName="Lily" lastName="Carbajal" />);
    const bullets = screen.getByRole("list").textContent ?? "";
    expect(bullets).toContain("\u201CLily C.\u201D");
  });
});

describe("LeaderboardConsent — checkbox", () => {
  it("renders a real <input type='checkbox'>", () => {
    render(<Harness />);
    const checkbox = screen.getByRole("checkbox");
    expect(checkbox.tagName).toBe("INPUT");
    expect(checkbox.getAttribute("type")).toBe("checkbox");
  });

  it("fires onChange with the new boolean when the box is toggled", () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const checkbox = screen.getByRole("checkbox") as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox);
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(checkbox.checked).toBe(true);
    fireEvent.click(checkbox);
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it("honors an explicit checkboxId so a parent region can label it", () => {
    render(
      <LeaderboardConsent
        firstName="Lily"
        lastName="C"
        sex="female"
        checked={false}
        onChange={() => {}}
        checkboxId="consent-123"
      />,
    );
    expect(screen.getByRole("checkbox").id).toBe("consent-123");
  });
});
