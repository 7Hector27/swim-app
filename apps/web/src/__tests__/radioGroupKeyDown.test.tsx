import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { handleRadioGroupKeyDown } from "@/lib/radioGroupKeys";

const TIMES = ["4:00", "4:30", "5:00", "5:30"];

function renderTimes(chosen: string | null, onPick: (time: string) => void) {
  render(
    <div role="radiogroup" onKeyDown={handleRadioGroupKeyDown}>
      {TIMES.map((time) => (
        <button
          key={time}
          type="button"
          role="radio"
          aria-checked={time === chosen}
          onClick={() => onPick(time)}
        >
          {time}
        </button>
      ))}
    </div>,
  );
}

it.each([
  ["nothing is picked yet", null, "4:00", "ArrowLeft", "5:30"],
  ["nothing is picked yet", null, "4:00", "ArrowRight", "4:30"],
  ["a time is picked", "4:30", "4:30", "ArrowUp", "4:00"],
  ["the last time is picked", "5:30", "5:30", "ArrowDown", "4:00"],
])("moves one step from the focused time when %s", (_when, chosen, focused, key, expected) => {
  const onPick = vi.fn();
  renderTimes(chosen, onPick);
  const start = screen.getByRole("radio", { name: focused });
  start.focus();
  fireEvent.keyDown(start, { key });
  expect(onPick).toHaveBeenCalledExactlyOnceWith(expected);
  expect(screen.getByRole("radio", { name: expected })).toHaveFocus();
});
