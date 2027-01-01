import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { WeekDayAvailability } from "@swim-app/shared";

import BookDayPicker from "@/content/BookCalendarContent/BookDayPicker";

const DAYS = [{ date: "2026-10-27", dayState: "open", openCount: 3 }] as WeekDayAvailability[];

it("brings the chosen day into view by moving only the strip, never the page", () => {
  const scrollStrip = vi.fn();
  const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
  Element.prototype.scrollTo = scrollStrip;

  render(
    <BookDayPicker
      days={DAYS}
      selectedDate="2026-10-27"
      todayStr="2026-10-26"
      onDaySelect={vi.fn()}
    />,
  );

  expect(scrollStrip).toHaveBeenCalledWith(expect.objectContaining({ behavior: "auto" }));
  expect(scrollStrip.mock.calls[0]?.[0]).not.toHaveProperty("top");
  expect(scrollIntoView).not.toHaveBeenCalled();
});
