import { vi, describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock("@/lib/actions/notes", () => ({
  createNoteAction: vi.fn(),
}));

vi.mock("@/content/BookCalendarContent/actions", () => ({
  fetchSlotsDirectAction: vi.fn(),
  findFirstAvailableDayAction: vi.fn().mockResolvedValue({ firstAvailableDate: null }),
}));

vi.mock("../content/LessonDetailContent/actions", () => ({
  cancelLessonAction: vi.fn(),
  cancelBatchRemainingAction: vi.fn(),
  rescheduleLessonAction: vi.fn(),
}));

vi.mock("@/components/ConfirmDialog", () => ({
  default: () => <div data-testid="confirm-dialog" />,
}));
vi.mock("@/components/AddNoteForm", () => ({
  default: () => <form data-testid="add-note-form" />,
}));

import LessonDetailContent, {
  type HouseholdSwimmer,
} from "../content/LessonDetailContent/LessonDetailContent";
import type { LessonLocation, UpcomingLesson } from "@swim-app/shared";

const LESSON_ID = "aaaaaaaa-0000-0000-0000-000000000001";
const SWIMMER_ID = "bbbbbbbb-0000-0000-0000-000000000002";
const LOCATION_ID = "cccccccc-0000-0000-0000-000000000003";

const lesson: UpcomingLesson = {
  id: LESSON_ID,
  locationId: LOCATION_ID,
  locationName: "Egret Park",
  startsAt: "2025-06-01T15:00:00.000Z",
  durationMinutes: 30,
  type: "private",
  status: "approved",
  swimmers: [{ swimmerId: SWIMMER_ID, firstName: "Alex", lastName: "Smith" }],
  expiresAt: null,
  approvedAt: "2025-05-30T10:00:00.000Z",
  declinedAt: null,
  declineReason: null,
  movedAt: null,
  previousStartsAt: null,
  createdAt: "2025-05-29T10:00:00.000Z",
  batchId: null,
  batchMode: null,
};

const locations: LessonLocation[] = [
  {
    id: LOCATION_ID,
    name: "Egret Park",
    address: "123 Palm Street",
    city: "Palos Verdes",
    state: "CA",
    zip: "90274",
    isHomePool: true,
    isActive: true,
    priority: 999,
    isDefaultHomePool: false,
    approvalStatus: "approved",
    approvalReason: null,
    driveTimeFailedAt: null,
  },
];

const householdSwimmers: HouseholdSwimmer[] = [
  { id: SWIMMER_ID, ageYears: 7 },
];

// 2025-01-15 anchor — fixed reference now so countdown wording is
// deterministic. Pair it with lesson.startsAt values relative to this.
const NOW_ISO = "2025-01-15T15:00:00.000Z";

function futureLesson(overrides: Partial<UpcomingLesson> = {}): UpcomingLesson {
  return { ...lesson, startsAt: "2099-01-01T00:00:00.000Z", ...overrides };
}

function render_(lessonArg: UpcomingLesson, props: Partial<Parameters<typeof LessonDetailContent>[0]> = {}) {
  return render(
    <LessonDetailContent
      lesson={lessonArg}
      locations={locations}
      isViewer={false}
      isCoach={false}
      householdSwimmers={householdSwimmers}
      nowIso={NOW_ISO}
      {...props}
    />,
  );
}

describe("LessonDetailContent — hero", () => {
  it("links the Back link to /dashboard/lessons", () => {
    render_(futureLesson());
    const back = screen.getByRole("link", { name: /Lessons/i });
    expect(back).toHaveAttribute("href", "/dashboard/lessons");
  });

  it("renders the Confirmed status pill for an approved lesson", () => {
    render_(futureLesson({ status: "approved" }));
    expect(screen.getByText("Confirmed")).toBeInTheDocument();
  });

  it("renders Waiting for Coach Jason for a pending lesson", () => {
    render_(futureLesson({ status: "pending" }));
    expect(screen.getByText("Waiting for Coach Jason")).toBeInTheDocument();
  });

  it("renders Completed for a completed lesson", () => {
    render_({ ...lesson, status: "completed" });
    expect(screen.getByText("Completed")).toBeInTheDocument();
  });

  it("renders Canceled for a canceled lesson", () => {
    render_({ ...lesson, status: "canceled" });
    expect(screen.getByText("Canceled")).toBeInTheDocument();
  });

  it("renders Declined for a declined lesson", () => {
    render_(futureLesson({ status: "declined" }));
    expect(screen.getByText("Declined")).toBeInTheDocument();
  });

  it("renders Missed for a no_show lesson (parent copy)", () => {
    render_({ ...lesson, status: "no_show" });
    expect(screen.getByText("Missed")).toBeInTheDocument();
  });
});

describe("LessonDetailContent — countdown (LA time)", () => {
  // January 15 2025 in LA is still Jan 15 regardless of UTC offset for
  // these early-day timestamps — kept stable by converting both the
  // lesson start and now through LA.

  it("renders TODAY when the lesson starts on the same LA day", () => {
    render_({ ...lesson, startsAt: "2025-01-15T20:00:00.000Z" });
    expect(screen.getByText("TODAY")).toBeInTheDocument();
  });

  it("renders TOMORROW when the lesson is the next LA day", () => {
    render_({ ...lesson, startsAt: "2025-01-16T20:00:00.000Z" });
    expect(screen.getByText("TOMORROW")).toBeInTheDocument();
  });

  it("renders IN N DAYS for a future lesson 5 LA days out", () => {
    render_({ ...lesson, startsAt: "2025-01-20T20:00:00.000Z" });
    expect(screen.getByText("IN 5 DAYS")).toBeInTheDocument();
  });

  it("renders N DAYS AGO for a past lesson", () => {
    render_({ ...lesson, startsAt: "2025-01-11T20:00:00.000Z" });
    expect(screen.getByText("4 DAYS AGO")).toBeInTheDocument();
  });

  it("renders 1 DAY AGO for yesterday", () => {
    render_({ ...lesson, startsAt: "2025-01-14T20:00:00.000Z" });
    expect(screen.getByText("1 DAY AGO")).toBeInTheDocument();
  });
});

describe("LessonDetailContent — action card variants", () => {
  it("renders Reschedule, Add to calendar, and Cancel for an approved future lesson", () => {
    render_(futureLesson());
    expect(screen.getByRole("link", { name: /Reschedule/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Add to calendar/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cancel this lesson/i })).toBeInTheDocument();
    expect(
      screen.getByText(/Canceling tells Coach Jason right away/),
    ).toBeInTheDocument();
  });

  it("renders only Cancel request for a pending future lesson", () => {
    render_(futureLesson({ status: "pending" }));
    expect(screen.queryByRole("link", { name: /Reschedule/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /Add to calendar/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Cancel request/i })).toBeInTheDocument();
    expect(
      screen.getByText(/Coach Jason hasn’t confirmed this time yet/),
    ).toBeInTheDocument();
  });

  it("renders one Book another lesson action for a past lesson", () => {
    // approved + past (lesson.startsAt < NOW_ISO)
    render_({ ...lesson, startsAt: "2025-01-10T20:00:00.000Z" });
    const link = screen.getByRole("link", { name: "Book another lesson" });
    expect(link).toHaveAttribute("href", "/dashboard/book");
    expect(screen.queryByRole("link", { name: /Reschedule/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Cancel/i })).toBeNull();
  });

  it("renders one Book another lesson action for a completed lesson", () => {
    render_({ ...lesson, startsAt: "2025-01-10T20:00:00.000Z", status: "completed" });
    expect(screen.getByRole("link", { name: "Book another lesson" })).toBeInTheDocument();
  });

  it.each(["declined", "expired", "canceled"] as const)(
    "offers nothing to change on a %s lesson whose time is still ahead",
    (status) => {
      render_(futureLesson({ status }));
      expect(screen.getByRole("link", { name: "Book another lesson" })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Reschedule|Add to calendar/ })).toBeNull();
      expect(screen.queryByText(/^IN \d+ DAYS$/)).toBeNull();
      expect(screen.queryByRole("button", { name: /Cancel/i })).toBeNull();
    },
  );

  it("shows the family why Coach declined", () => {
    render_(futureLesson({ status: "declined", declineReason: "I'm at a meet that day." }));
    expect(screen.getByRole("heading", { name: "Why Coach Jason declined" })).toBeInTheDocument();
    expect(screen.getByText("I'm at a meet that day.")).toBeInTheDocument();
  });

  it("hides Reschedule and Cancel for viewers (shows view-only note)", () => {
    render_(futureLesson(), { isViewer: true });
    expect(screen.queryByRole("link", { name: /Reschedule/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Cancel this lesson/i })).toBeNull();
    expect(screen.getByText(/view this lesson but not change it/i)).toBeInTheDocument();
  });

  it("hides Reschedule and Cancel for coaches on the parent route", () => {
    // Coaches have their own management surface at /coach/lessons/:id;
    // defense in depth, in case a coach token reaches this page.
    render_(futureLesson(), { isCoach: true });
    expect(screen.queryByRole("link", { name: /Reschedule/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Cancel this lesson/i })).toBeNull();
  });

  it("links Reschedule to the existing /dashboard/lessons/[id]/reschedule route", () => {
    render_(futureLesson());
    expect(screen.getByRole("link", { name: /Reschedule/ })).toHaveAttribute(
      "href",
      `/dashboard/lessons/${LESSON_ID}/reschedule`,
    );
  });
});

describe("LessonDetailContent — swimmers card", () => {
  it("renders a swimmer row linking to /dashboard/swimmers/[id] with the full name", () => {
    render_(futureLesson());
    const swimmerLink = screen.getByRole("link", { name: /Alex Smith/ });
    expect(swimmerLink).toHaveAttribute("href", `/dashboard/swimmers/${SWIMMER_ID}`);
  });

  it("renders Age N when the swimmer is in the household list", () => {
    render_(futureLesson());
    expect(screen.getByText(/Age 7 · See progress/)).toBeInTheDocument();
  });

  it("omits the age line when the swimmer is not in the household list", () => {
    render_(futureLesson(), { householdSwimmers: [] });
    expect(screen.queryByText(/Age/)).toBeNull();
    expect(screen.getByText("See progress")).toBeInTheDocument();
  });
});

describe("LessonDetailContent — where card", () => {
  it("renders the full address and a Directions link to Google Maps", () => {
    render_(futureLesson());
    expect(
      screen.getByText("123 Palm Street, Palos Verdes, CA 90274"),
    ).toBeInTheDocument();
    const directions = screen.getByRole("link", { name: /Directions/ });
    expect(directions).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=123%20Palm%20Street%2C%20Palos%20Verdes%2C%20CA%2090274",
    );
    expect(directions).toHaveAttribute("target", "_blank");
    expect(directions).toHaveAttribute("rel", "noreferrer");
  });

  it("falls back to the pool name when the location is not in the locations list", () => {
    render_(futureLesson(), { locations: [] });
    const directions = screen.getByRole("link", { name: /Directions/ });
    expect(directions).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=Egret%20Park",
    );
  });

  it("hides the Directions link when the pool is a scrubbed stub", () => {
    const stubLocation: LessonLocation = {
      ...locations[0]!,
      address: "",
      city: "",
      state: "",
      zip: "",
      isActive: false,
    };
    render_(futureLesson(), { locations: [stubLocation] });
    expect(screen.queryByRole("link", { name: /Directions/ })).toBeNull();
    // Pool name still renders.
    expect(screen.getByText(/Egret Park/)).toBeInTheDocument();
  });
});

describe("LessonDetailContent — details card", () => {
  it("renders the Price tile when chargeAmountCents is a positive integer", () => {
    render_(futureLesson({ chargeAmountCents: 6000 }));
    expect(screen.getByText("Price")).toBeInTheDocument();
    expect(screen.getByText("$60.00")).toBeInTheDocument();
  });

  it("hides the Price tile when chargeAmountCents is null", () => {
    render_(futureLesson({ chargeAmountCents: null }));
    expect(screen.queryByText("Price")).toBeNull();
  });

  it("hides the Price tile when chargeAmountCents is 0 (free lesson)", () => {
    render_(futureLesson({ chargeAmountCents: 0 }));
    expect(screen.queryByText("Price")).toBeNull();
  });

  it("renders the Moved by Jason line when movedAt and previousStartsAt are set", () => {
    const moved = futureLesson({
      movedAt: "2099-01-01T12:00:00.000Z",
      previousStartsAt: "2099-01-01T15:00:00.000Z",
    });
    render_(moved);
    expect(screen.getByText(/Moved by Jason/)).toBeInTheDocument();
  });
});

describe("LessonDetailContent — batch siblings", () => {
  const batchLesson: UpcomingLesson = futureLesson({
    batchId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    batchMode: "weekly",
  });
  const sibling: UpcomingLesson = {
    ...lesson,
    id: "aaaaaaaa-0000-0000-0000-000000000099",
    startsAt: "2099-01-08T00:00:00.000Z",
    batchId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    batchMode: "weekly",
  };

  it("renders Cancel remaining lessons for a batch lesson with siblings", () => {
    render_(batchLesson, { batchSiblings: [batchLesson, sibling] });
    expect(
      screen.getByRole("button", { name: /cancel remaining lessons/i }),
    ).toBeInTheDocument();
  });

  it("hides Cancel remaining lessons when the batch has no other siblings", () => {
    render_(batchLesson, { batchSiblings: [batchLesson] });
    expect(
      screen.queryByRole("button", { name: /cancel remaining lessons/i }),
    ).toBeNull();
  });

  it("hides Cancel remaining lessons for viewers", () => {
    render_(batchLesson, { batchSiblings: [batchLesson, sibling], isViewer: true });
    expect(
      screen.queryByRole("button", { name: /cancel remaining lessons/i }),
    ).toBeNull();
  });

  it("renders the Upcoming in this booking list with other siblings only", () => {
    render_(batchLesson, { batchSiblings: [batchLesson, sibling] });
    expect(screen.getByText("Upcoming in this booking")).toBeInTheDocument();
    expect(screen.getByText("1 lesson")).toBeInTheDocument();
  });

  it("hides the Upcoming in this booking list for a non-batch lesson", () => {
    render_(futureLesson());
    expect(screen.queryByText("Upcoming in this booking")).toBeNull();
  });
});

describe("LessonDetailContent — isCoach guard", () => {
  it("does not render note forms when isCoach is false", () => {
    render_(lesson);
    expect(screen.queryByTestId("add-note-form")).toBeNull();
    expect(screen.queryByText("Lesson notes")).toBeNull();
  });

  it("renders note forms when isCoach is true", () => {
    render_(lesson, { isCoach: true });
    expect(screen.getByTestId("add-note-form")).toBeInTheDocument();
    expect(screen.getByText("Lesson notes")).toBeInTheDocument();
  });
});
