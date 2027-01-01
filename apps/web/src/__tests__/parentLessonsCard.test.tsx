// Render-level coverage for the redesigned parent Lessons page: the
// pending "Waiting for Jason" tag, hidden Calendar button on pending
// next-lesson, recurring "Every <weekday>" tag, and the removal of the
// old MULTI-BOOKING / WEEKLY / HOME POOL badges.

import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";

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

const NOW_ISO = "2026-10-26T17:00:00.000Z"; // Mon Oct 26 10:00 AM PDT

function makeLesson(overrides: Partial<UpcomingLesson> & Pick<UpcomingLesson, "id" | "startsAt">): UpcomingLesson {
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
});

describe("Next-lesson card", () => {
  it("renders 'Waiting for Jason' when the next lesson is pending, with no Calendar or Reschedule", () => {
    const pending = makeLesson({
      id: "p-1",
      startsAt: "2026-10-27T17:00:00-07:00",
      status: "pending",
    });
    render(
      <ParentLessonsContent
        lessons={[pending]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    expect(screen.getByLabelText("Next lesson")).toBeInTheDocument();
    expect(screen.getByText(/Waiting for Jason/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Calendar/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Directions/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Reschedule/ })).toBeNull();
  });

  it("renders 'Confirmed' and the Calendar action when the next lesson is approved", () => {
    const approved = makeLesson({
      id: "a-1",
      startsAt: "2026-10-27T17:00:00-07:00",
      status: "approved",
    });
    render(
      <ParentLessonsContent
        lessons={[approved]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    expect(screen.getByText(/Confirmed/)).toBeInTheDocument();
    const calendarLink = screen.getByRole("link", { name: /Calendar/ });
    expect(calendarLink).toHaveAttribute("href", "/api/lessons/a-1/calendar.ics");
  });

  it("renders a back-to-back time range and 'N lessons back to back' when chained", () => {
    const swimmer = { swimmerId: "sw-1", firstName: "Aldito", lastName: "R" };
    const chain = [
      makeLesson({ id: "l1", startsAt: "2026-10-26T16:00:00-07:00", swimmers: [swimmer] }),
      makeLesson({ id: "l2", startsAt: "2026-10-26T16:30:00-07:00", swimmers: [swimmer] }),
      makeLesson({ id: "l3", startsAt: "2026-10-26T17:00:00-07:00", swimmers: [swimmer] }),
    ];
    render(
      <ParentLessonsContent
        lessons={chain}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    expect(screen.getByText(/3 lessons back to back/)).toBeInTheDocument();
    // The anchor starts at 4 PM PDT; the chain ends at 5:30 PM PDT.
    expect(screen.getByText(/4:00 PM to 5:30 PM/)).toBeInTheDocument();
  });

  it("builds a Google Maps Directions link from the next lesson's address", () => {
    const approved = makeLesson({
      id: "a-1",
      startsAt: "2026-10-27T17:00:00-07:00",
    });
    render(
      <ParentLessonsContent
        lessons={[approved]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    const directions = screen.getByRole("link", { name: /Directions/ });
    expect(directions).toHaveAttribute(
      "href",
      `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
        "13490 Jamboree Rd, Irvine, CA 92602",
      )}`,
    );
    expect(directions).toHaveAttribute("target", "_blank");
    expect(directions).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("hides the Directions action when the next lesson is at the household's home pool", () => {
    const homeApproved = makeLesson({
      id: "h-1",
      startsAt: "2026-10-27T17:00:00-07:00",
      isHomePool: true,
    });
    render(
      <ParentLessonsContent
        lessons={[homeApproved]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    expect(screen.queryByRole("link", { name: /Directions/ })).toBeNull();
  });
});

describe("Lesson row — tags and removed badges", () => {
  it("shows 'Waiting for Jason' only on the pending lesson row in the group list", () => {
    // Two lessons: next-lesson card consumes the earlier one, the row
    // renders the later pending one.
    const next = makeLesson({ id: "next", startsAt: "2026-10-27T17:00:00-07:00", status: "approved" });
    const row = makeLesson({ id: "row", startsAt: "2026-10-30T17:00:00-07:00", status: "pending" });
    render(
      <ParentLessonsContent
        lessons={[next, row]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    // The pending row should carry the Waiting tag; the confirmed next-lesson
    // card renders the "Confirmed" status line instead.
    const tags = screen.getAllByText(/Waiting for Jason/);
    expect(tags.length).toBe(1);
  });

  it("renders the 'Every <weekday>' recurring label for weekly-batch siblings", () => {
    const first = makeLesson({
      id: "r1",
      startsAt: "2026-10-27T17:00:00-07:00", // Tuesday
      status: "approved",
      batchId: "b1",
      batchMode: "weekly",
    });
    const sibling = makeLesson({
      id: "r2",
      startsAt: "2026-11-03T17:00:00-07:00", // next Tuesday
      status: "approved",
      batchId: "b1",
      batchMode: "weekly",
    });
    render(
      <ParentLessonsContent
        lessons={[first, sibling]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    // The first lesson is picked as the next-lesson card (no tag there).
    // The sibling renders in the list and should show "Every Tuesday".
    expect(screen.getByText(/Every Tuesday/)).toBeInTheDocument();
  });

  it("does not render any of the retired MULTI-BOOKING / WEEKLY / HOME POOL badges", () => {
    const next = makeLesson({ id: "n1", startsAt: "2026-10-27T17:00:00-07:00", status: "approved" });
    const batchMulti = makeLesson({
      id: "m1",
      startsAt: "2026-10-30T17:00:00-07:00",
      status: "approved",
      batchId: "b-multi",
      batchMode: "manual",
    });
    const homePool = makeLesson({
      id: "h1",
      startsAt: "2026-11-06T17:00:00-07:00",
      status: "approved",
      isHomePool: true,
    });
    render(
      <ParentLessonsContent
        lessons={[next, batchMulti, homePool]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    expect(screen.queryByText(/MULTI[\s-]?BOOKING/i)).toBeNull();
    expect(screen.queryByText(/^WEEKLY$/i)).toBeNull();
    expect(screen.queryByText(/^HOME POOL$/i)).toBeNull();
    expect(screen.queryByText(/^Home pool$/i)).toBeNull();
  });
});

describe("Next-lesson card — stretched link to lesson detail", () => {
  it("exposes the whole card as a link to the detail page with an accessible name describing the lesson", () => {
    const approved = makeLesson({
      id: "a-1",
      startsAt: "2026-10-27T17:00:00-07:00",
      isHomePool: true,
    });
    render(
      <ParentLessonsContent
        lessons={[approved]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    const link = screen.getByRole("link", {
      name: /^Lesson details, Tue, Oct 27, 5:00 PM to 5:30 PM, Aldito$/,
    });
    expect(link).toHaveAttribute("href", "/dashboard/lessons/a-1");
  });

  it("keeps Calendar and Reschedule pointed at their own targets, not at the detail page", () => {
    const approved = makeLesson({
      id: "b-1",
      startsAt: "2026-10-27T17:00:00-07:00",
      isHomePool: true,
    });
    render(
      <ParentLessonsContent
        lessons={[approved]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    const calendar = screen.getByRole("link", { name: /Calendar/ });
    const reschedule = screen.getByRole("link", { name: /Reschedule/ });
    expect(calendar).toHaveAttribute("href", "/api/lessons/b-1/calendar.ics");
    expect(reschedule).toHaveAttribute("href", "/dashboard/lessons/b-1/reschedule");
    // Neither action tile shares the detail-page href.
    expect(calendar.getAttribute("href")).not.toBe("/dashboard/lessons/b-1");
    expect(reschedule.getAttribute("href")).not.toBe("/dashboard/lessons/b-1");
  });

  it("puts the detail link first in DOM order so tab lands on it before Calendar, then Reschedule", () => {
    const approved = makeLesson({
      id: "c-1",
      startsAt: "2026-10-27T17:00:00-07:00",
      isHomePool: true, // hides Directions so the sequence is link → Calendar → Reschedule
    });
    render(
      <ParentLessonsContent
        lessons={[approved]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    const nextCard = screen.getByLabelText("Next lesson");
    const links = Array.from(nextCard.querySelectorAll("a"));
    const sequence = links.map((anchor) => anchor.getAttribute("href"));
    expect(sequence).toEqual([
      "/dashboard/lessons/c-1",
      "/api/lessons/c-1/calendar.ics",
      "/dashboard/lessons/c-1/reschedule",
    ]);
  });

  it("drops the day pill (Today / Tomorrow / weekday) next to NEXT LESSON", () => {
    const approved = makeLesson({
      id: "d-1",
      startsAt: "2026-10-27T17:00:00-07:00", // Tomorrow in LA
      isHomePool: true,
    });
    render(
      <ParentLessonsContent
        lessons={[approved]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    const nextCard = screen.getByLabelText("Next lesson");
    // The day pill used to repeat the date. The restyle removes it in
    // favor of the Details link on the right side of the badge row.
    expect(within(nextCard).queryByText(/^Tomorrow$/)).toBeNull();
    expect(within(nextCard).queryByText(/^Today$/)).toBeNull();
    expect(within(nextCard).getByText(/^Details$/)).toBeInTheDocument();
  });
});

describe("Groups and page chrome", () => {
  it("renders the H1 and the '<n> upcoming' subtitle counting all lessons", () => {
    const lessons = [
      makeLesson({ id: "l1", startsAt: "2026-10-27T17:00:00-07:00" }),
      makeLesson({ id: "l2", startsAt: "2026-11-03T17:00:00-07:00" }),
      makeLesson({ id: "l3", startsAt: "2026-11-10T17:00:00-07:00" }),
    ];
    render(
      <ParentLessonsContent
        lessons={lessons}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    expect(screen.getByRole("heading", { level: 1, name: /^Lessons$/ })).toBeInTheDocument();
    expect(screen.getByText(/3 upcoming/)).toBeInTheDocument();
  });

  it("subtracts the next-lesson chain from group counts in the headings", () => {
    const swimmer = { swimmerId: "sw-1", firstName: "Aldito", lastName: "R" };
    // Three back-to-back lessons form the next-lesson card. Two more on
    // Friday land in "This week" — the heading should read "2 more lessons",
    // not 5.
    const lessons = [
      makeLesson({ id: "c1", startsAt: "2026-10-26T16:00:00-07:00", swimmers: [swimmer] }),
      makeLesson({ id: "c2", startsAt: "2026-10-26T16:30:00-07:00", swimmers: [swimmer] }),
      makeLesson({ id: "c3", startsAt: "2026-10-26T17:00:00-07:00", swimmers: [swimmer] }),
      makeLesson({ id: "x1", startsAt: "2026-10-30T16:00:00-07:00", swimmers: [swimmer] }),
      makeLesson({ id: "x2", startsAt: "2026-10-30T17:00:00-07:00", swimmers: [swimmer] }),
    ];
    render(
      <ParentLessonsContent
        lessons={lessons}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    expect(screen.getByRole("heading", { level: 2, name: /^This week$/ })).toBeInTheDocument();
    expect(screen.getByText(/2 more lessons/)).toBeInTheDocument();
  });

  it("gives the first visible group heading no top margin, even when a next-lesson card exists and 'This week' is empty", () => {
    // Anchor on today (consumes nothing else), then two lessons that both
    // land in next-week in LA — no 'This week' group should be produced.
    const anchor = makeLesson({ id: "anchor", startsAt: "2026-10-27T17:00:00-07:00" });
    const nextWeekA = makeLesson({ id: "nw-a", startsAt: "2026-11-03T17:00:00-07:00" });
    const nextWeekB = makeLesson({ id: "nw-b", startsAt: "2026-11-05T17:00:00-07:00" });
    const { container } = render(
      <ParentLessonsContent
        lessons={[anchor, nextWeekA, nextWeekB]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    const nextWeekSection = container.querySelector('[data-group-key="next-week"]');
    expect(nextWeekSection).not.toBeNull();
    // First visible group should be flush — no "mt-6" / "mt-8" top margin,
    // so on desktop its heading lines up with the next-lesson card to its
    // left in the grid.
    const className = nextWeekSection?.className ?? "";
    expect(className).toContain("mt-0");
    expect(className).not.toMatch(/\bmt-6\b/);
    expect(className).not.toMatch(/\bmt-8\b/);
  });

  it("still separates subsequent groups with a top margin", () => {
    // Three lessons: the first is picked as the next-lesson, the second
    // stays in "This week" (first visible group, expected mt-0), the
    // third lands in November (second visible group, expected mt-6).
    const anchor = makeLesson({ id: "a", startsAt: "2026-10-27T17:00:00-07:00" }); // this week
    const extraThisWeek = makeLesson({ id: "x", startsAt: "2026-10-30T17:00:00-07:00" }); // this week
    const monthLesson = makeLesson({ id: "m", startsAt: "2026-11-10T17:00:00-07:00" }); // November
    const { container } = render(
      <ParentLessonsContent
        lessons={[anchor, extraThisWeek, monthLesson]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    const thisWeekSection = container.querySelector('[data-group-key="this-week"]');
    const novSection = container.querySelector('[data-group-key="2026-11"]');
    expect(thisWeekSection?.className).toContain("mt-0");
    expect(novSection?.className).toMatch(/\bmt-6\b/);
  });

  it("renders 'Tap any lesson to reschedule or cancel.' below the upcoming list", () => {
    const next = makeLesson({ id: "l1", startsAt: "2026-10-27T17:00:00-07:00" });
    render(
      <ParentLessonsContent
        lessons={[next]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    expect(screen.getByText(/Tap any lesson to reschedule or cancel\./)).toBeInTheDocument();
  });
});

describe("viewers", () => {
  it("get no Reschedule button and no reschedule or cancel hint", () => {
    render(
      <ParentLessonsContent
        lessons={[makeLesson({ id: "l-view", startsAt: "2026-12-24T16:00:00-08:00" })]}
        canManage={false}
        initialPast={[]}
        initialPastCursor={null}
        nowIso="2026-12-23T20:00:00.000Z"
      />,
    );
    expect(screen.queryByRole("link", { name: /Reschedule/ })).toBeNull();
    expect(screen.queryByText(/to reschedule or cancel/)).toBeNull();
  });
});
