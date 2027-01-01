// Coverage for the restyled /dashboard next-lesson card: date heading is
// a stretched Link to /dashboard/lessons/[id]; Calendar and Reschedule
// keep their own targets; DOM order (link → Calendar → Reschedule) sets
// the tab sequence; the day pill is gone and a "Details ›" hint sits in
// the top-right corner.

import { vi, describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

import type { UpcomingLesson } from "@swim-app/shared";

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

import NextLessonCard from "../content/ParentDashboardContent/NextLessonCard";

function makeLesson(
  overrides: Partial<UpcomingLesson> & Pick<UpcomingLesson, "id" | "startsAt">,
): UpcomingLesson {
  return {
    locationId: "loc-A",
    locationName: "Carbajal Home Pool",
    durationMinutes: 30,
    type: "private",
    status: "approved",
    swimmers: [{ swimmerId: "sw-1", firstName: "Timmy", lastName: "C" }],
    expiresAt: null,
    approvedAt: null,
    declinedAt: null,
    declineReason: null,
    movedAt: null,
    previousStartsAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    batchId: null,
    batchMode: null,
    locationAddress: "15333 Culver Dr",
    locationCity: "Irvine",
    locationState: "CA",
    locationZip: "92604",
    isHomePool: true, // hides Directions so tab order is link → Calendar → Reschedule
    ...overrides,
  };
}

describe("Dashboard next-lesson card — stretched link to lesson detail", () => {
  it("exposes the whole card as a link to the detail page with an accessible name describing the lesson", () => {
    const lesson = makeLesson({
      id: "d-1",
      startsAt: "2026-12-31T17:00:00-08:00",
    });
    render(<NextLessonCard canReschedule lesson={lesson} />);
    const link = screen.getByRole("link", {
      name: /^Lesson details, Thu, Dec 31, 5:00 to 5:30 PM, Timmy$/,
    });
    expect(link).toHaveAttribute("href", "/dashboard/lessons/d-1");
  });

  it("keeps Calendar and Reschedule pointed at their own targets, not at the detail page", () => {
    const lesson = makeLesson({
      id: "d-2",
      startsAt: "2026-12-31T17:00:00-08:00",
    });
    render(<NextLessonCard canReschedule lesson={lesson} />);
    const calendar = screen.getByRole("link", { name: /Calendar/ });
    const reschedule = screen.getByRole("link", { name: /Reschedule/ });
    expect(calendar).toHaveAttribute("href", "/api/lessons/d-2/calendar.ics");
    expect(reschedule).toHaveAttribute("href", "/dashboard/lessons/d-2/reschedule");
    expect(calendar.getAttribute("href")).not.toBe("/dashboard/lessons/d-2");
    expect(reschedule.getAttribute("href")).not.toBe("/dashboard/lessons/d-2");
  });

  it("puts the detail link first in DOM order so tab lands on it before Calendar, then Reschedule", () => {
    const lesson = makeLesson({
      id: "d-3",
      startsAt: "2026-12-31T17:00:00-08:00",
    });
    const { container } = render(<NextLessonCard canReschedule lesson={lesson} />);
    const hrefs = Array.from(container.querySelectorAll("a")).map((anchor) =>
      anchor.getAttribute("href"),
    );
    const detailIndex = hrefs.indexOf("/dashboard/lessons/d-3");
    const calendarIndex = hrefs.indexOf("/api/lessons/d-3/calendar.ics");
    const rescheduleIndex = hrefs.indexOf("/dashboard/lessons/d-3/reschedule");
    expect(detailIndex).toBe(0);
    expect(calendarIndex).toBeGreaterThan(detailIndex);
    expect(rescheduleIndex).toBeGreaterThan(calendarIndex);
  });

  it("drops the day pill (Today / Tomorrow / weekday) next to NEXT LESSON and renders a Details hint instead", () => {
    const lesson = makeLesson({
      id: "d-4",
      startsAt: "2026-12-28T17:00:00-08:00", // Tomorrow relative to pinned date
    });
    render(<NextLessonCard canReschedule lesson={lesson} />);
    expect(screen.queryByText(/^Tomorrow$/)).toBeNull();
    expect(screen.queryByText(/^Today$/)).toBeNull();
    expect(screen.getByText(/^Details$/)).toBeInTheDocument();
  });

  it("hides Reschedule from viewers", () => {
    render(<NextLessonCard canReschedule={false} lesson={makeLesson({ id: "d-5", startsAt: "2026-12-31T17:00:00-08:00" })} />);
    expect(screen.queryByRole("link", { name: /reschedule/i })).toBeNull();
  });

  it("offers no calendar file or reschedule while the request is waiting", () => {
    render(
      <NextLessonCard
        canReschedule
        lesson={makeLesson({
          id: "d-6",
          startsAt: "2026-12-31T17:00:00-08:00",
          status: "pending",
        })}
      />,
    );
    expect(screen.getByText("Waiting for Jason")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /calendar|Reschedule/i })).toBeNull();
  });
});
