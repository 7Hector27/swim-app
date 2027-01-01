import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import {
  lastLessonStart,
  resolveRecurringWeeks,
} from "../content/BookCalendarContent/bookingRules";
import WeeksStepper from "../content/BookCalendarContent/WeeksStepper";

const MAX_WEEKS = 10;
const MAX_NOTICE = "Up to 10 weeks can be booked from this start date.";
const MIN_NOTICE = "Weekly lessons need at least 2 weeks.";

function Harness({ initialWeeks = 4 }: { initialWeeks?: number }) {
  const [state, setState] = useState<{ weeks: number; notice: string | null }>({
    weeks: initialWeeks,
    notice: null,
  });
  return (
    <WeeksStepper
      weeks={state.weeks}
      maxWeeks={MAX_WEEKS}
      notice={state.notice}
      lastLessonLabel="Wed, Mar 10"
      onChangeWeeks={(next) => setState(resolveRecurringWeeks(next, MAX_WEEKS))}
    />
  );
}

const field = () => screen.getByRole("spinbutton", { name: "Number of weeks" });
const minus = () => screen.getByRole("button", { name: "One week fewer" });
const plus = () => screen.getByRole("button", { name: "One week more" });
const type = (value: string) => fireEvent.change(field(), { target: { value } });

describe("WeeksStepper", () => {
  it("steps by one and reads the new length out", () => {
    render(<Harness />);
    fireEvent.click(plus());
    expect(field()).toHaveValue("5");
    expect(screen.getByRole("status")).toHaveTextContent("5 weeks");
    fireEvent.click(minus());
    expect(field()).toHaveAttribute("aria-valuetext", "4 weeks");
    expect(screen.getByText("Last lesson Wed, Mar 10")).toBeInTheDocument();
  });

  it("stops at 2 and at the most weeks", () => {
    const { unmount } = render(<Harness initialWeeks={2} />);
    expect(minus()).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(minus());
    expect(field()).toHaveValue("2");
    unmount();

    render(<Harness initialWeeks={MAX_WEEKS} />);
    expect(plus()).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(plus());
    expect(field()).toHaveValue("10");
  });

  it("lets them type a two-digit number", () => {
    render(<Harness />);
    type("1");
    expect(field()).toHaveValue("1");
    type("10");
    expect(field()).toHaveValue("10");
    expect(screen.queryByText(MAX_NOTICE)).toBeNull();
  });

  it("sets a number over the limit to the limit, and says so", () => {
    render(<Harness />);
    type("15");
    expect(field()).toHaveValue("10");
    expect(screen.getByRole("status")).toHaveTextContent(MAX_NOTICE);
    expect(field()).toHaveAccessibleDescription(`${MAX_NOTICE} Last lesson Wed, Mar 10`);
    fireEvent.click(minus());
    expect(screen.queryByText(MAX_NOTICE)).toBeNull();
  });

  it.each([["1"], [""], ["0"]])("sets %j to 2 when they leave the field", (typed) => {
    render(<Harness />);
    type(typed);
    fireEvent.blur(field());
    expect(field()).toHaveValue("2");
    expect(screen.getByRole("status")).toHaveTextContent(MIN_NOTICE);
  });

  it("works with the arrow, Home, End and Enter keys", () => {
    render(<Harness />);
    fireEvent.keyDown(field(), { key: "ArrowUp" });
    expect(field()).toHaveValue("5");
    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(field()).toHaveValue("4");
    fireEvent.keyDown(field(), { key: "End" });
    expect(field()).toHaveValue("10");
    fireEvent.keyDown(field(), { key: "ArrowUp" });
    expect(field()).toHaveValue("10");
    fireEvent.keyDown(field(), { key: "Home" });
    expect(field()).toHaveValue("2");
    type("1");
    fireEvent.keyDown(field(), { key: "Enter" });
    expect(field()).toHaveValue("2");
  });
});

describe("lastLessonStart", () => {
  it("leaves out skipped weeks and follows a week moved to another time", () => {
    const first = { startsAt: "2027-03-04T00:30:00.000Z", status: "open" as const };
    const moved = { startsAt: "2027-03-12T00:30:00.000Z", status: "open" as const };
    const skipped = { startsAt: "2027-03-18T00:30:00.000Z", status: "skipped" as const };
    expect(lastLessonStart([moved, first, skipped])).toBe(moved.startsAt);
    expect(lastLessonStart([skipped])).toBeNull();
  });
});
