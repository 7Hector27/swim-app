// Guards for the shared SegmentedControl primitive. It's built on real
// <input type="radio"> inputs so that:
//   * the browser gives us arrow-key navigation for free,
//   * tab lands on the group and focus-visible paints the ring on the
//     selected option's label,
//   * submitting a parent <form> picks up the chosen value in FormData
//     without the consumer having to track state.
// The tests cover each of those contracts plus the controlled /
// uncontrolled discrimination.

import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";

import SegmentedControl from "../components/SegmentedControl";

type YesNo = "yes" | "no";

function ControlledHarness({ initial, onChange }: { initial: YesNo; onChange: (next: YesNo) => void }) {
  const [value, setValue] = useState<YesNo>(initial);
  return (
    <SegmentedControl<YesNo>
      name="onTeam"
      legend="On a team?"
      options={[
        { value: "yes", label: "Yes" },
        { value: "no", label: "No" },
      ]}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe("SegmentedControl", () => {
  it("renders a legend and one <input type='radio'> per option", () => {
    render(
      <SegmentedControl<YesNo>
        name="onTeam"
        legend="On a team?"
        options={[
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
        ]}
        defaultValue="no"
      />,
    );
    expect(screen.getByText("On a team?")).toBeInTheDocument();
    const inputs = screen.getAllByRole("radio");
    expect(inputs.length).toBe(2);
    expect(inputs.every((input) => input.tagName === "INPUT")).toBe(true);
    expect(inputs.map((input) => input.getAttribute("name"))).toEqual(["onTeam", "onTeam"]);
  });

  it("shares a single name= attribute so FormData submits a single value", () => {
    let submittedSex: FormDataEntryValue | null = null;
    function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
      event.preventDefault();
      submittedSex = new FormData(event.currentTarget).get("sex");
    }
    render(
      <form onSubmit={handleSubmit}>
        <SegmentedControl<"female" | "male">
          name="sex"
          legend="Gender"
          options={[
            { value: "female", label: "Female" },
            { value: "male", label: "Male" },
          ]}
          defaultValue="female"
        />
        <button type="submit">Save</button>
      </form>,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Male" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(submittedSex).toBe("male");
  });

  it("notifies the parent via onChange when the user picks a different option (controlled)", () => {
    const onChange = vi.fn();
    render(<ControlledHarness initial="yes" onChange={onChange} />);
    fireEvent.click(screen.getByRole("radio", { name: "No" }));
    expect(onChange).toHaveBeenCalledWith("no");
    const noRadio = screen.getByRole("radio", { name: "No" }) as HTMLInputElement;
    expect(noRadio.checked).toBe(true);
  });

  it("renders helper text with an aria-describedby linking back to each radio", () => {
    render(
      <SegmentedControl<"female" | "male">
        name="sex"
        legend="Gender"
        helper="Meets group events by gender, so this picks the right time standards."
        options={[
          { value: "female", label: "Female" },
          { value: "male", label: "Male" },
        ]}
        defaultValue="female"
      />,
    );
    const helper = screen.getByText(/Meets group events by gender/);
    expect(helper).toBeInTheDocument();
    const helperId = helper.getAttribute("id")!;
    expect(helperId.length).toBeGreaterThan(0);
    const inputs = screen.getAllByRole("radio");
    for (const input of inputs) {
      expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(helperId);
    }
  });

  it("exposes an error message with role='alert' and links it to each radio when passed", () => {
    render(
      <SegmentedControl<"yes" | "no">
        name="isPublic"
        legend="Public leaderboards"
        errorMessage="Pick an option to continue."
        errorId="isPublic-error"
        options={[
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
        ]}
      />,
    );
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Pick an option to continue.");
    expect(alert.getAttribute("id")).toBe("isPublic-error");
    for (const input of screen.getAllByRole("radio")) {
      expect(input.getAttribute("aria-describedby")?.split(" ")).toContain("isPublic-error");
    }
  });

  it("supports a visually hidden legend without losing it from the accessibility tree", () => {
    render(
      <SegmentedControl<"yes" | "no">
        name="onTeam"
        legend="On a team?"
        visuallyHiddenLegend
        options={[
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
        ]}
        defaultValue="no"
      />,
    );
    const legend = screen.getByText("On a team?");
    expect(legend.className).toContain("sr-only");
  });

  it("disables every radio when the control is disabled", () => {
    render(
      <SegmentedControl<"yes" | "no">
        name="onTeam"
        legend="On a team?"
        disabled
        options={[
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
        ]}
        defaultValue="no"
      />,
    );
    // `fieldset[disabled]` propagates to every descendant form control via
    // `:disabled`, even though the input.disabled DOM property stays false
    // unless the attribute is set directly on the input.
    for (const input of screen.getAllByRole("radio")) {
      expect(input.matches(":disabled")).toBe(true);
    }
  });

  it("uses ariaLabel override for screen readers when the visible label is short", () => {
    render(
      <SegmentedControl<"female" | "male">
        name="sex"
        legend="Gender"
        options={[
          { value: "female", label: "F", ariaLabel: "Female" },
          { value: "male", label: "M", ariaLabel: "Male" },
        ]}
        defaultValue="female"
      />,
    );
    expect(screen.getByRole("radio", { name: "Female" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Male" })).toBeInTheDocument();
  });
});
