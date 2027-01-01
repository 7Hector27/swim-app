import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type {
  CoachBatchPreviewBody,
  CoachHouseholdSearchResult,
  LessonLocation,
  WeekAvailabilityResponse,
} from "@swim-app/shared";

import { addDays, mondayOf } from "@/lib/calendarDate";
import { laDateTimeToUtcIso } from "@/components/CoachTimePicker/helpers";

const actions = vi.hoisted(() => ({
  searchHouseholdsAction: vi.fn(),
  submitCoachBookingAction: vi.fn(),
  submitCoachBatchAction: vi.fn(),
  previewCoachBatchAction: vi.fn(),
  fetchCoachRangeAction: vi.fn(),
  fetchCoachWeekLessonsAction: vi.fn(),
  fetchFamilyDetailsAction: vi.fn(),
  fetchFamilyHomePoolsAction: vi.fn(),
}));
vi.mock("../content/CoachBookLessonContent/actions", () => actions);

import CoachBookLessonContent from "../content/CoachBookLessonContent";

// ── Fixtures ──────────────────────────────────────────────────────────────────

// The suite clock is pinned to Monday, Oct 26, 2026, 10:00 AM in LA.
const TODAY = "2026-10-26";
const HOUSEHOLD_ID = "00000000-0000-4000-8000-000000000001";
const TIMMY_ID = "00000000-0000-4000-8000-000000000011";
const LILY_ID = "00000000-0000-4000-8000-000000000012";
const GHOST_ID = "00000000-0000-4000-8000-000000000013";
const HOME_POOL_ID = "00000000-0000-4000-8000-000000000021";
const SHARED_POOL_ID = "00000000-0000-4000-8000-000000000031";
const LESSON_ID = "00000000-0000-4000-8000-000000000041";

const HOUSEHOLD: CoachHouseholdSearchResult = {
  householdId: HOUSEHOLD_ID,
  householdName: "Carbajal household",
  memberFullNames: ["Hector Carbajal"],
  swimmers: [
    { id: TIMMY_ID, firstName: "Timmy", lastName: "Carbajal", isArchived: false },
    { id: LILY_ID, firstName: "Lily", lastName: "Carbajal", isArchived: false },
    { id: GHOST_ID, firstName: "Ghost", lastName: "Carbajal", isArchived: true },
  ],
  homePoolLocationId: HOME_POOL_ID,
};

function pool(overrides: Partial<LessonLocation>): LessonLocation {
  return {
    id: SHARED_POOL_ID,
    name: "Swallows Park",
    address: "1 Test St",
    city: "Irvine",
    state: "CA",
    zip: "92620",
    isHomePool: false,
    isActive: true,
    priority: 1,
    isDefaultHomePool: false,
    approvalStatus: "approved",
    approvalReason: null,
    driveTimeFailedAt: null,
    ...overrides,
  };
}

const HOME_POOL = pool({
  id: HOME_POOL_ID,
  name: "Carbajal Home Pool",
  isHomePool: true,
  isDefaultHomePool: true,
});

const OPEN_TIMES = ["16:30", "16:45", "17:00", "17:15", "17:30"];

// Tuesday to Friday open, Monday and the weekend off.
function weekOf(date: string): WeekAvailabilityResponse {
  const monday = mondayOf(date);
  return {
    needsApproval: false,
    days: Array.from({ length: 7 }, (_, index) => {
      const dayDate = addDays(monday, index);
      const isOpen = index >= 1 && index <= 4;
      return {
        date: dayDate,
        dayState: isOpen ? ("open" as const) : ("closed" as const),
        openCount: isOpen ? OPEN_TIMES.length : 0,
        totalCount: isOpen ? OPEN_TIMES.length : 0,
        teachingWindows: [],
        slots: isOpen
          ? OPEN_TIMES.map((time) => ({
              startsAt: laDateTimeToUtcIso(dayDate, time),
              state: "available" as const,
            }))
          : [],
      };
    }),
  } as unknown as WeekAvailabilityResponse;
}

// Weekly index 2 is full and index 4 is a day off, unless `states` says
// otherwise. Everything else is open.
function previewFor(body: CoachBatchPreviewBody, states: Record<number, string>) {
  const starts =
    body.mode === "manual"
      ? body.picks.map((pick) => pick.startsAt)
      : Array.from({ length: body.weeks }, (_, index) =>
          laDateTimeToUtcIso(addDays(body.startDate, index * 7), body.pattern[0]!.timeOfDay),
        );
  return {
    kind: "ok",
    data: {
      picks: starts.map((startsAt, index) => ({
        index,
        startsAt,
        durationMinutes: 30,
        swimmerIds: [TIMMY_ID],
        state: states[index] ?? "available",
        resolvedLocationId: body.locationId,
        poolMoved: false,
        priceCents: 6000,
      })),
      totalCents: starts.length * 6000,
      balanceCents: 61_000,
      insufficientBalance: false,
    },
  };
}

function mockPreview(states: Record<number, string> = {}) {
  actions.previewCoachBatchAction.mockImplementation(async (body: CoachBatchPreviewBody) =>
    previewFor(body, states),
  );
}

function renderPage(isPrefilled = true) {
  return render(
    <CoachBookLessonContent
      initialHousehold={isPrefilled ? HOUSEHOLD : null}
      initialSwimmerIds={isPrefilled ? [TIMMY_ID] : []}
      namedPools={[pool({})]}
      bookingMaxAdvanceWeeks={10}
      today={TODAY}
    />,
  );
}

async function pickTime(day: RegExp, time: string) {
  fireEvent.click(await screen.findByRole("button", { name: day }));
  fireEvent.click(await screen.findByRole("button", { name: time }));
}

function chooseMode(label: string) {
  fireEvent.click(screen.getByRole("radio", { name: label }));
}

async function openWeekly() {
  await screen.findByRole("button", { name: /^Tuesday, Oct 27/ });
  chooseMode("Weekly");
  return screen.findByText("The 8 weeks");
}

beforeEach(() => {
  vi.clearAllMocks();
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  actions.searchHouseholdsAction.mockResolvedValue({ ok: true, data: [HOUSEHOLD] });
  actions.fetchFamilyDetailsAction.mockResolvedValue({
    [HOUSEHOLD_ID]: { ownerFullName: "Hector Carbajal", balanceCents: 61_000, alwaysChargeOneKidRate: false },
  });
  actions.fetchFamilyHomePoolsAction.mockResolvedValue([HOME_POOL]);
  actions.fetchCoachWeekLessonsAction.mockResolvedValue([]);
  actions.fetchCoachRangeAction.mockImplementation(async ({ date }: { date: string }) =>
    weekOf(date),
  );
  actions.submitCoachBookingAction.mockImplementation(async (body: { startsAt: string }) => ({
    kind: "created",
    lesson: { id: LESSON_ID, startsAt: body.startsAt, durationMinutes: 30 },
  }));
  mockPreview();
});

afterEach(cleanup);

// ── Who ───────────────────────────────────────────────────────────────────────

describe("Who step", () => {
  function search(query: string) {
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: query } });
  }

  it("shows the family once with its owner and balance, and never an archived swimmer", async () => {
    renderPage(false);
    search("carbajal");
    const card = await screen.findByRole("button", { name: /Carbajal family/ });
    await waitFor(() => expect(card).toHaveTextContent("Hector Carbajal · Owner"));
    expect(card).toHaveTextContent("$610.00");
    expect(card.textContent?.match(/Hector Carbajal/g)).toHaveLength(1);

    fireEvent.click(card);
    expect(screen.getByRole("button", { name: "Timmy" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Lily" })).toBeInTheDocument();
    expect(screen.queryByText(/Ghost/)).toBeNull();
    expect(screen.queryByText(/archived$/)).toBeNull();
  });

  it("preselects the swimmer the search matched", async () => {
    renderPage(false);
    search("timmy");
    fireEvent.click(await screen.findByRole("button", { name: /Carbajal family/ }));
    expect(screen.getByRole("button", { name: "Timmy" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Lily" })).toHaveAttribute("aria-pressed", "false");
    // The check is drawn in the chip's own two colors: text for the disc,
    // fill for the mark.
    const check = within(screen.getByRole("button", { name: "Timmy" })).getByTestId("picked-check");
    expect(check.querySelector("circle")).toHaveAttribute("fill", "currentColor");
    expect(check.querySelector("path")).toHaveAttribute("stroke", "var(--color-accent)");
    expect(
      within(screen.getByRole("button", { name: "Lily" })).queryByTestId("picked-check"),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Pick a time" })).toBeEnabled();
  });

  it("keeps Pick a time disabled until a swimmer is picked", async () => {
    renderPage(false);
    expect(screen.getByRole("button", { name: "Pick a time" })).toBeDisabled();
    search("carbajal");
    fireEvent.click(await screen.findByRole("button", { name: /Carbajal family/ }));
    expect(screen.getByRole("button", { name: "Pick a time" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Lily" }));
    fireEvent.click(screen.getByRole("button", { name: "Pick a time" }));
    expect(screen.getByRole("heading", { name: "When?" })).toBeInTheDocument();
  });

  it("shows an error with a retry when the search fails, not an empty result", async () => {
    actions.searchHouseholdsAction.mockResolvedValue({ ok: false, reason: "server" });
    renderPage(false);
    search("carbajal");
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't run that search.");
    expect(screen.queryByText(/No families found/)).toBeNull();
    actions.searchHouseholdsAction.mockResolvedValue({ ok: true, data: [HOUSEHOLD] });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /Carbajal family/ })).toBeInTheDocument();
  });

  it("says so when nothing matches", async () => {
    actions.searchHouseholdsAction.mockResolvedValue({ ok: true, data: [] });
    renderPage(false);
    search("zzz");
    expect(await screen.findByText(/No families found/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

// ── One lesson ────────────────────────────────────────────────────────────────

describe("One lesson", () => {
  it("skips Who when a swimmer is prefilled and starts on the home pool", async () => {
    renderPage();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(await screen.findByRole("radio", { name: /Carbajal Home Pool/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Pick a time first" })).toBeDisabled();
  });

  it.each(["pending", "rejected"] as const)(
    "doesn't offer a home pool that is %s, even as the default",
    async (approvalStatus) => {
      actions.fetchFamilyHomePoolsAction.mockResolvedValue([{ ...HOME_POOL, approvalStatus }]);
      renderPage();
      await waitFor(() =>
        expect(screen.getByRole("radio", { name: /Swallows Park/ })).toBeChecked(),
      );
      expect(screen.queryByRole("radio", { name: /Carbajal Home Pool/ })).toBeNull();
    },
  );

  it("names the time on the button, books it, and shows the Done step", async () => {
    renderPage();
    await pickTime(/^Wednesday, Oct 28/, "4:30 PM");
    expect(await screen.findByText("Balance goes from $610.00 to $550.00.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Book Wed 4:30 PM" }));

    expect(await screen.findByRole("heading", { name: "Lesson booked" })).toBeInTheDocument();
    expect(actions.submitCoachBookingAction).toHaveBeenCalledWith(
      expect.objectContaining({
        householdId: HOUSEHOLD_ID,
        swimmerIds: [TIMMY_ID],
        locationId: HOME_POOL_ID,
        startsAt: laDateTimeToUtcIso("2026-10-28", "16:30"),
        overrideWindow: false,
        chargeType: "balance",
      }),
    );
    expect(screen.getByText("Wed, Oct 28 · 4:30 PM")).toBeInTheDocument();
    expect(screen.getByText("$60.00 from balance")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View lesson" })).toHaveAttribute(
      "href",
      `/coach/lessons/${LESSON_ID}`,
    );
    expect(screen.queryByRole("link", { name: "Back to schedule" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Book another for Carbajal" }));
    expect(screen.getByRole("heading", { name: "When?" })).toBeInTheDocument();
    expect(screen.getByText("Timmy Carbajal")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pick a time first" })).toBeDisabled();
  });

  it("swaps the balance line and the Done rows for a free lesson", async () => {
    renderPage();
    await pickTime(/^Tuesday, Oct 27/, "4:45 PM");
    fireEvent.click(screen.getByRole("radio", { name: "Free lesson" }));
    expect(screen.getByTestId("balance-line")).toHaveTextContent("Nothing is charged.");
    fireEvent.click(screen.getByRole("button", { name: "Book Tue 4:45 PM" }));
    await screen.findByRole("heading", { name: "Lesson booked" });
    expect(actions.submitCoachBookingAction).toHaveBeenCalledWith(
      expect.objectContaining({ chargeType: "free" }),
    );
    expect(screen.getByText("Free lesson")).toBeInTheDocument();
    expect(screen.queryByText("New balance")).toBeNull();
  });

  it("blocks a charge the balance can't cover but still allows a free lesson", async () => {
    actions.fetchFamilyDetailsAction.mockResolvedValue({
      [HOUSEHOLD_ID]: { ownerFullName: null, balanceCents: 1_000, alwaysChargeOneKidRate: false },
    });
    renderPage();
    await pickTime(/^Tuesday, Oct 27/, "4:30 PM");
    expect(await screen.findByText(/\$50\.00 short/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Book Tue 4:30 PM" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Free lesson" }));
    expect(screen.getByRole("button", { name: "Book Tue 4:30 PM" })).toBeEnabled();
  });

  it("books a custom time only after every server warning is checked", async () => {
    actions.submitCoachBookingAction.mockResolvedValueOnce({
      kind: "warnings",
      body: {
        error: "warnings_not_acknowledged",
        warnings: {
          outsideHours: true,
          maxAdvanceExceeded: false,
          travelBufferViolated: false,
          dailyCapExceeded: true,
          blockedTimeOverlap: false,
        },
      },
    });
    renderPage();
    await screen.findByRole("button", { name: /^Tuesday, Oct 27/ });
    fireEvent.click(screen.getByRole("button", { name: "Pick a custom time" }));
    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-10-28" } });
    fireEvent.change(screen.getByLabelText("Time"), { target: { value: "07:15" } });
    fireEvent.click(screen.getByRole("button", { name: "Use this time" }));
    fireEvent.click(await screen.findByRole("button", { name: "Book Wed 7:15 AM" }));

    const bookAnyway = await screen.findByRole("button", { name: "Book Wed 7:15 AM anyway" });
    expect(bookAnyway).toBeDisabled();
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes).toHaveLength(2);
    fireEvent.click(checkboxes[0]!);
    expect(bookAnyway).toBeDisabled();
    fireEvent.click(checkboxes[1]!);
    fireEvent.click(bookAnyway);
    await screen.findByRole("heading", { name: "Lesson booked" });
    expect(actions.submitCoachBookingAction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        overrideWindow: true,
        acknowledgedWarnings: expect.objectContaining({
          outsideHours: true,
          dailyCapExceeded: true,
          travelBufferViolated: false,
        }),
      }),
    );
  });

  it("drops a time that was just taken and says so", async () => {
    actions.submitCoachBookingAction.mockResolvedValue({ kind: "slot_unavailable" });
    renderPage();
    await pickTime(/^Tuesday, Oct 27/, "4:30 PM");
    fireEvent.click(screen.getByRole("button", { name: "Book Tue 4:30 PM" }));
    expect(await screen.findByText(/isn't available anymore/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pick a time first" })).toBeDisabled();
  });

  it("keeps the picked time when the coach goes back to change the swimmer", async () => {
    renderPage();
    await pickTime(/^Tuesday, Oct 27/, "4:30 PM");
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(screen.getByRole("button", { name: "Lily" }));
    fireEvent.click(screen.getByRole("button", { name: "Pick a time" }));
    expect(screen.getByText("Timmy Carbajal, Lily Carbajal")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Book Tue 4:30 PM" })).toBeEnabled();
    expect(screen.getByRole("radio", { name: "Charge $80.00" })).toBeChecked();
  });
});

describe("covered time slots", () => {
  function coveredTimes() {
    return within(screen.getByRole("group", { name: "Open times" }))
      .getAllByRole("button")
      .filter((button) => button.dataset.covered === "true")
      .map((button) => button.textContent);
  }

  it.each(["One lesson", "Several dates"])("lights every slot the lesson covers in %s", async (mode) => {
    renderPage();
    await screen.findByRole("button", { name: /^Tuesday, Oct 27/ });
    chooseMode(mode);
    await pickTime(/^Tuesday, Oct 27/, "4:30 PM");
    expect(coveredTimes()).toEqual(["4:30 PM", "4:45 PM"]);
    expect(screen.getByRole("button", { name: "4:30 PM" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "4:45 PM" })).toHaveAttribute("aria-pressed", "false");
  });

  it("lights four slots for 60 minutes", async () => {
    renderPage();
    await screen.findByRole("button", { name: /^Tuesday, Oct 27/ });
    fireEvent.click(screen.getByRole("radio", { name: "60 min" }));
    await pickTime(/^Tuesday, Oct 27/, "4:30 PM");
    expect(coveredTimes()).toEqual(["4:30 PM", "4:45 PM", "5:00 PM", "5:15 PM"]);
  });
});

// ── Several dates ─────────────────────────────────────────────────────────────

describe("Several dates", () => {
  it("keeps picks across days and weeks, and removes them from the summary", async () => {
    renderPage();
    await screen.findByRole("button", { name: /^Tuesday, Oct 27/ });
    chooseMode("Several dates");
    await pickTime(/^Tuesday, Oct 27/, "4:30 PM");
    await pickTime(/^Thursday, Oct 29/, "5:00 PM");
    expect(
      screen.getByRole("button", { name: /^Tuesday, Oct 27.*picked 4:30 PM/ }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    await pickTime(/^Wednesday, Nov 4/, "4:45 PM");

    const list = screen.getByRole("list", { name: "Picked dates" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("heading", { name: "3 lessons" })).toBeInTheDocument();
    expect(screen.getByText("Balance goes from $610.00 to $430.00.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Book 3 lessons" })).toBeEnabled());

    fireEvent.click(screen.getByRole("button", { name: "Remove Thu, Oct 29 · 5:00 PM" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Book 2 lessons" })).toBeInTheDocument();
  });

  it("charges the 1-swimmer price for a family on the 1-kid rate", async () => {
    actions.fetchFamilyDetailsAction.mockResolvedValue({
      [HOUSEHOLD_ID]: {
        ownerFullName: "Hector Carbajal",
        balanceCents: 61_000,
        alwaysChargeOneKidRate: true,
      },
    });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /Change/ }));
    fireEvent.click(screen.getByRole("button", { name: /Lily/ }));
    fireEvent.click(screen.getByRole("button", { name: /Pick a time/ }));
    chooseMode("Several dates");
    await pickTime(/^Tuesday, Oct 27/, "4:30 PM");
    await pickTime(/^Thursday, Oct 29/, "5:00 PM");
    // Two swimmers, 45 minutes: $90 a lesson, not the $120 group price.
    expect(await screen.findByText("Balance goes from $610.00 to $430.00.")).toBeInTheDocument();
  });

  it("books every pick at once and lists them on Done", async () => {
    actions.submitCoachBatchAction.mockResolvedValue({
      kind: "created",
      data: { lessonIds: [LESSON_ID, TIMMY_ID] },
    });
    renderPage();
    await screen.findByRole("button", { name: /^Tuesday, Oct 27/ });
    chooseMode("Several dates");
    await pickTime(/^Tuesday, Oct 27/, "4:30 PM");
    await pickTime(/^Thursday, Oct 29/, "5:00 PM");
    const book = screen.getByRole("button", { name: "Book 2 lessons" });
    await waitFor(() => expect(book).toBeEnabled());
    fireEvent.click(book);

    expect(await screen.findByRole("heading", { name: "2 lessons booked" })).toBeInTheDocument();
    const dates = screen.getByRole("list", { name: "Booked dates" });
    expect(within(dates).getByText("Tue, Oct 27 · 4:30 PM")).toBeInTheDocument();
    expect(within(dates).getByText("Thu, Oct 29 · 5:00 PM")).toBeInTheDocument();
    expect(screen.getByText("$120.00 from balance")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View schedule" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "View lesson" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Back to schedule" })).toBeNull();
    // Dates is a row like the others, with the same divider under each.
    expect(dates.closest("dd")?.previousElementSibling).toHaveTextContent("Dates");
    const rows = Array.from(dates.closest("dl")!.children);
    expect(rows.map((row) => row.querySelector("dt")?.textContent)).toEqual([
      "Dates",
      "Length",
      "Pool",
      "Charged",
      "New balance",
    ]);
    expect(new Set(rows.map((row) => row.className)).size).toBe(1);
  });

  it("flags a pick the server won't take and blocks Book until it's removed", async () => {
    mockPreview({ 1: "outside_hours" });
    renderPage();
    await screen.findByRole("button", { name: /^Tuesday, Oct 27/ });
    chooseMode("Several dates");
    await pickTime(/^Tuesday, Oct 27/, "4:30 PM");
    await pickTime(/^Thursday, Oct 29/, "5:00 PM");
    expect(await screen.findByText("5:00 PM is outside your hours")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Book 2 lessons" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Remove Thu, Oct 29 · 5:00 PM" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Book 1 lesson" })).toBeEnabled());
  });

  it("only offers lengths this endpoint accepts for the group size", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(screen.getByRole("button", { name: "Lily" }));
    fireEvent.click(screen.getByRole("button", { name: "Pick a time" }));
    expect(screen.getByRole("radio", { name: "30 min" })).toBeEnabled();
    chooseMode("Several dates");
    expect(screen.getByRole("radio", { name: "30 min" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "45 min" })).toBeChecked();
  });
});

// ── Weekly ────────────────────────────────────────────────────────────────────

describe("Weekly", () => {
  it("spells out the rule and blocks Book until every flagged week is handled", async () => {
    mockPreview({ 2: "unavailable", 4: "day_closed" });
    actions.submitCoachBatchAction.mockResolvedValue({
      kind: "created",
      data: { lessonIds: [LESSON_ID] },
    });
    renderPage();
    await openWeekly();
    expect(screen.getByText("Every Tuesday at 4:30 PM, Oct 27 to Dec 15")).toBeInTheDocument();
    expect(screen.getByText("Full")).toBeInTheDocument();
    expect(screen.getByText("2 weeks")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Book 6 lessons" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Skip Tue, Nov 10" }));
    expect(screen.getByText("Skipped")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Book 6 lessons" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Other day for Tue, Nov 24" }));
    await pickTime(/^Thursday, Nov 26/, "5:00 PM");
    const book = await screen.findByRole("button", { name: "Book 7 lessons" });
    expect(book).toBeEnabled();
    expect(screen.queryByText("Needs a choice")).toBeNull();
    fireEvent.click(book);

    expect(await screen.findByRole("heading", { name: "7 lessons booked" })).toBeInTheDocument();
    expect(actions.submitCoachBatchAction).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: "weekly",
        startDate: "2026-10-27",
        weeks: 8,
        skips: [2],
        overrides: [{ index: 4, startsAt: laDateTimeToUtcIso("2026-11-26", "17:00") }],
        chargeType: "balance",
      }),
    );
  });

  it("caps the stepper at 10 weeks", async () => {
    renderPage();
    await openWeekly();
    const more = screen.getByRole("button", { name: "One week more" });
    fireEvent.click(more);
    fireEvent.click(more);
    expect(screen.getByText("10 weeks")).toBeInTheDocument();
    expect(more).toBeDisabled();
  });

  it("rechecks the weeks when a time is taken during booking", async () => {
    renderPage();
    await openWeekly();
    actions.submitCoachBatchAction.mockResolvedValue({
      kind: "picks_conflict",
      conflicts: [{ index: 1, startsAt: "2026-11-03T23:30:00.000Z", state: "unavailable" }],
    });
    mockPreview({ 1: "unavailable" });
    const book = screen.getByRole("button", { name: "Book 8 lessons" });
    await waitFor(() => expect(book).toBeEnabled());
    fireEvent.click(book);
    expect(await screen.findByText(/Nothing was booked/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Skip Tue, Nov 3" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Book 7 lessons" })).toBeDisabled();
  });
});
