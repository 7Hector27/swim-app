// MonthCalendarCard (desktop-only) coverage: day states (next, lesson,
// today, past), month navigation, click-to-scroll + focus on a lesson
// day, and the "N more lesson(s) in <month>" link. jsdom doesn't honor
// media queries so the calendar is always in the DOM here — that's fine,
// its own content and interactions are what we assert.

import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

import type { UpcomingLesson } from "@swim-app/shared";

process.env["NEXT_PUBLIC_API_URL"] = "http://localhost:3001";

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

const { mockSearchParams, mockRouterReplace } = vi.hoisted(() => ({
  mockSearchParams: new URLSearchParams(),
  mockRouterReplace: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockRouterReplace, push: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => mockSearchParams,
}));

import ParentLessonsContent from "../content/ParentLessonsContent/ParentLessonsContent";

// Pin "now" to Wed Dec 23 2026 12:00 PST so Dec 24 = Tomorrow = anchor.
const NOW_ISO = "2026-12-23T20:00:00.000Z"; // 12 PM PST

function makeLesson(
  overrides: Partial<UpcomingLesson> & Pick<UpcomingLesson, "id" | "startsAt">,
): UpcomingLesson {
  return {
    locationId: "loc-A",
    locationName: "Aldo House Pool",
    durationMinutes: 30,
    type: "private",
    status: "approved",
    swimmers: [{ swimmerId: "sw-1", firstName: "Aldito", lastName: "R" }],
    expiresAt: null,
    approvedAt: null,
    declinedAt: null,
    declineReason: null,
    movedAt: null,
    previousStartsAt: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    batchId: null,
    batchMode: null,
    locationAddress: "13490 Jamboree Rd",
    locationCity: "Irvine",
    locationState: "CA",
    locationZip: "92602",
    isHomePool: false,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Array.from(mockSearchParams.keys())) mockSearchParams.delete(key);
  // jsdom doesn't implement scrollIntoView; setup stubs Element.prototype
  // already but we re-stub here as a spy so we can assert it was called.
  Element.prototype.scrollIntoView = vi.fn();
});

// Lessons plus one in January that drives the "more lessons in January" link.
const anchorLesson = makeLesson({ id: "l-anchor", startsAt: "2026-12-24T16:00:00-08:00" });
const friLesson = makeLesson({ id: "l-fri", startsAt: "2026-12-25T16:00:00-08:00" });
const tuesLesson = makeLesson({ id: "l-tue-29", startsAt: "2026-12-29T16:00:00-08:00" });
const janLesson = makeLesson({ id: "l-jan-5", startsAt: "2027-01-05T16:00:00-08:00" });
const DECEMBER_LESSONS = [anchorLesson, friLesson, tuesLesson, janLesson];

function renderPage(initialLessons: UpcomingLesson[] = DECEMBER_LESSONS) {
  return render(
    <ParentLessonsContent
      initialLessons={initialLessons}
      initialHasMore={false}
      initialPast={[]}
      initialPastCursor={null}
      nowIso={NOW_ISO}
    />,
  );
}

function getCalendar(): HTMLElement {
  return screen.getByRole("region", { name: /Lessons calendar/i });
}

describe("MonthCalendarCard — day states", () => {
  it("renders the next-lesson day as a button labelled 'next lesson'", () => {
    renderPage();
    const calendar = getCalendar();
    const anchorDay = within(calendar).getByRole("button", {
      name: /Thursday, December 24, next lesson/i,
    });
    expect(anchorDay).toBeInTheDocument();
    expect(anchorDay.tagName).toBe("BUTTON");
  });

  it("renders other upcoming-lesson days as 'lesson' buttons (no next-lesson label)", () => {
    renderPage();
    const calendar = getCalendar();
    expect(
      within(calendar).getByRole("button", { name: /Friday, December 25, lesson/i }),
    ).toBeInTheDocument();
    expect(
      within(calendar).getByRole("button", { name: /Tuesday, December 29, lesson/i }),
    ).toBeInTheDocument();
  });

  it("marks today with an accessible 'Today' label", () => {
    renderPage();
    const calendar = getCalendar();
    expect(within(calendar).getByLabelText(/Today, Wednesday, December 23/i)).toBeInTheDocument();
  });

  it("includes a pending lesson day in the lesson state (pending counts as a lesson day)", () => {
    const pendingNearby = makeLesson({
      id: "l-pending",
      startsAt: "2026-12-26T16:00:00-08:00",
      status: "pending",
    });
    renderPage([...DECEMBER_LESSONS, pendingNearby]);
    const calendar = getCalendar();
    expect(
      within(calendar).getByRole("button", { name: /Saturday, December 26, lesson/i }),
    ).toBeInTheDocument();
  });
});

describe("MonthCalendarCard — month navigation", () => {
  it("renders the anchor month heading on initial load", () => {
    renderPage();
    const calendar = getCalendar();
    expect(within(calendar).getByRole("heading", { name: /December 2026/i })).toBeInTheDocument();
  });

  it("clicking Next month shifts the heading to January 2027 and exposes January's lesson day", () => {
    renderPage();
    const calendar = getCalendar();
    fireEvent.click(within(calendar).getByRole("button", { name: /Next month/i }));
    expect(within(calendar).getByRole("heading", { name: /January 2027/i })).toBeInTheDocument();
    // The anchor isn't in January, so Jan 5 renders as a plain 'lesson' day.
    expect(
      within(calendar).getByRole("button", { name: /Tuesday, January 5, lesson/i }),
    ).toBeInTheDocument();
  });

  it("clicking Previous month returns to November 2026 and drops the anchor state", () => {
    renderPage();
    const calendar = getCalendar();
    fireEvent.click(within(calendar).getByRole("button", { name: /Previous month/i }));
    expect(within(calendar).getByRole("heading", { name: /November 2026/i })).toBeInTheDocument();
    // No upcoming lessons in November, so no 'lesson' buttons there.
    expect(within(calendar).queryByRole("button", { name: /next lesson/i })).toBeNull();
  });
});

describe("MonthCalendarCard — click-to-scroll", () => {
  it("clicking a lesson day scrolls that lesson's card into view and focuses it", () => {
    renderPage();
    const calendar = getCalendar();
    fireEvent.click(within(calendar).getByRole("button", { name: /Friday, December 25, lesson/i }));
    const target = document.getElementById(`lesson-${friLesson.id}`);
    expect(target).not.toBeNull();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(target);
  });

  it("clicking the next-lesson day scrolls the next-lesson card into view", () => {
    renderPage();
    const calendar = getCalendar();
    fireEvent.click(
      within(calendar).getByRole("button", { name: /Thursday, December 24, next lesson/i }),
    );
    const target = document.getElementById("next-lesson");
    expect(target).not.toBeNull();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(target);
  });
});

describe("MonthCalendarCard — more-lessons-in-month link", () => {
  it("renders a 'N more lesson(s) in <month>' link pointing at the first later month with lessons", () => {
    renderPage();
    const calendar = getCalendar();
    const link = within(calendar).getByRole("link", { name: /more lesson.*in January/i });
    expect(link).toHaveAttribute("href", "#group-2027-01");
  });

  it("omits the link when no later month has lessons", () => {
    renderPage([anchorLesson, friLesson, tuesLesson]); // no January
    const calendar = getCalendar();
    expect(within(calendar).queryByRole("link", { name: /more lesson/i })).toBeNull();
  });
});

describe("NextLessonCard — Directions-hidden empty-tile fix", () => {
  // The whole-card stretched link (date heading) is now a <Link> too, so
  // each case has one extra link alongside the action tiles.
  it("renders only two action tiles (Calendar, Reschedule) at a home pool, with no empty placeholder tile", () => {
    const homePoolApproved = makeLesson({
      id: "l-home",
      startsAt: "2026-12-24T16:00:00-08:00",
      isHomePool: true,
    });
    renderPage([homePoolApproved]);
    const nextCard = screen.getByLabelText("Next lesson");
    const links = within(nextCard).getAllByRole("link");
    expect(links.length).toBe(3);
    expect(within(nextCard).queryByRole("link", { name: /Directions/ })).toBeNull();
    expect(within(nextCard).getByRole("link", { name: /Calendar/ })).toBeInTheDocument();
    expect(within(nextCard).getByRole("link", { name: /Reschedule/ })).toBeInTheDocument();
  });

  it("renders only two action tiles (Directions, Reschedule) for a pending next lesson, no empty slot", () => {
    const pendingApproved = makeLesson({
      id: "l-pending",
      startsAt: "2026-12-24T16:00:00-08:00",
      status: "pending",
    });
    renderPage([pendingApproved]);
    const nextCard = screen.getByLabelText("Next lesson");
    const links = within(nextCard).getAllByRole("link");
    expect(links.length).toBe(3);
    expect(within(nextCard).queryByRole("link", { name: /Calendar/ })).toBeNull();
    expect(within(nextCard).getByRole("link", { name: /Directions/ })).toBeInTheDocument();
    expect(within(nextCard).getByRole("link", { name: /Reschedule/ })).toBeInTheDocument();
  });

  it("renders only one tile (Reschedule) when both Directions and Calendar are hidden (pending home pool)", () => {
    const pendingHome = makeLesson({
      id: "l-ph",
      startsAt: "2026-12-24T16:00:00-08:00",
      isHomePool: true,
      status: "pending",
    });
    renderPage([pendingHome]);
    const nextCard = screen.getByLabelText("Next lesson");
    const links = within(nextCard).getAllByRole("link");
    expect(links.length).toBe(2);
    expect(within(nextCard).getByRole("link", { name: /Reschedule/ })).toBeInTheDocument();
  });
});
