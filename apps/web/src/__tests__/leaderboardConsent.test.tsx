import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import LeaderboardConsent from "../components/LeaderboardConsent";
import LeaderboardFacts from "../components/LeaderboardFacts";

function factsText(): string[] {
  return screen.getAllByRole("listitem").map((item) => item.textContent ?? "");
}

describe("LeaderboardFacts", () => {
  it("says who sees what, what stays private and how to stop", () => {
    render(<LeaderboardFacts firstName="Lily" lastName="Carbajal" sex="female" />);
    expect(factsText()).toEqual([
      "Anyone can see \u201CLily C.\u201D, her gender, age group, meet times, rank and time standards. No account is needed.",
      "Her full name, birthday and photo stay private.",
      "You can turn this off anytime. It takes about a minute.",
    ]);
  });

  it.each([
    ["male" as const, "his gender, age group", "His full name"],
    [null, "their gender, age group", "Their full name"],
  ])("uses the right words when sex is %s", (sex, seen, kept) => {
    render(<LeaderboardFacts firstName="Owen" lastName="Perez" sex={sex} />);
    expect(factsText()[0]).toContain(seen);
    expect(factsText()[1]).toContain(kept);
  });

  it.each([
    ["", ""],
    ["Lily", ""],
  ])("explains the name style until both names are typed (%j, %j)", (firstName, lastName) => {
    render(<LeaderboardFacts firstName={firstName} lastName={lastName} sex={null} />);
    expect(factsText()[0]).toContain("a first name and last initial, like \u201CSam T.\u201D");
  });
});

describe("LeaderboardConsent", () => {
  it("names the swimmer and reports each tick", () => {
    const onChange = vi.fn();
    render(<LeaderboardConsent firstName="Lily" sex="female" checked={false} onChange={onChange} />);
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "I\u2019m Lily\u2019s parent or guardian and I agree to show her on public leaderboards.",
      }),
    );
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("says 'your swimmer' before a name is typed", () => {
    render(<LeaderboardConsent firstName="" sex={null} checked={false} onChange={() => {}} />);
    expect(
      screen.getByRole("checkbox", { name: /your swimmer\u2019s parent or guardian/ }),
    ).toBeInTheDocument();
  });
});
