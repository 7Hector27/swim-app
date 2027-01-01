import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen, act, cleanup, fireEvent, within } from "@testing-library/react";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
  vi.clearAllMocks();
  // Default: a benign idle no-op. Specific shortfall / error tests
  // override the return value with mockResolvedValueOnce.
  rescheduleActionMock.mockResolvedValue({ status: "idle" });
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/content/BookCalendarContent/actions", () => ({
  fetchRangeAction: vi.fn().mockResolvedValue(null),
  fetchMonthRangeAction: vi.fn().mockResolvedValue(null),
  findFirstAvailableDayAction: vi.fn().mockResolvedValue(null),
}));

const { rescheduleActionMock } = vi.hoisted(() => ({
  rescheduleActionMock: vi.fn(),
}));

vi.mock("../content/RescheduleContent/actions", () => ({
  rescheduleLessonAction: rescheduleActionMock,
}));

vi.mock("@/components/ConfirmDialog", () => ({
  default: ({ isPending, confirmLabel }: { isPending?: boolean; confirmLabel?: string }) => (
    <div data-testid="confirm-dialog" data-pending={isPending}>
      <button type="submit" disabled={isPending}>
        {confirmLabel ?? "Confirm"}
      </button>
    </div>
  ),
}));

import * as bookActions from "../content/BookCalendarContent/actions";
import RescheduleContent from "../content/RescheduleContent/RescheduleContent";
import BookingConfirmDialog from "../content/ParentDashboardContent/BookingConfirmDialog";
import type {
  LessonLocation,
  PoolClosure,
  UpcomingLesson,
  WeekAvailabilityResponse,
} from "@swim-app/shared";
import { getMondayOfWeek } from "../content/BookCalendarContent/helpers";

// ── fixtures ─────────────────────────────────────────────────────────────────

const LESSON_ID = "aaaaaaaa-0000-0000-0000-000000000001";
const LOCATION_ID = "cccccccc-0000-0000-0000-000000000003";
const SECOND_POOL_ID = "cccccccc-0000-0000-0000-000000000099";

const futureLesson: UpcomingLesson = {
  id: LESSON_ID,
  locationId: LOCATION_ID,
  locationName: "Egret Park",
  // 5:00 PM LA (UTC-7) — well in the future so the page doesn't bounce
  // viewers/past-lesson guards. Default duration is 30 min; one swimmer
  // means the length group is [30, 45, 60].
  startsAt: "2099-06-16T00:00:00.000Z",
  durationMinutes: 30,
  type: "private",
  status: "approved",
  swimmers: [{ swimmerId: "swimmer-1", firstName: "Alex", lastName: "Smith" }],
  expiresAt: null,
  approvedAt: null,
  declinedAt: null,
  declineReason: null,
  movedAt: null,
  previousStartsAt: null,
  createdAt: "2099-06-01T00:00:00.000Z",
  batchId: null,
  batchMode: null,
  chargeAmountCents: 6000,
};

const locations: LessonLocation[] = [
  {
    id: LOCATION_ID,
    name: "Egret Park",
    address: "1 Park Ave",
    city: "LA",
    state: "CA",
    zip: "90001",
    isHomePool: true,
    isActive: true,
    priority: 999,
    isDefaultHomePool: false,
    approvalStatus: "approved",
    approvalReason: null,
    driveTimeFailedAt: null,
  },
  {
    id: SECOND_POOL_ID,
    name: "Swallows Park",
    address: "2 Pool Rd",
    city: "LA",
    state: "CA",
    zip: "90002",
    isHomePool: false,
    isActive: true,
    priority: 5,
    isDefaultHomePool: false,
    approvalStatus: "approved",
    approvalReason: null,
    driveTimeFailedAt: null,
  },
];

const singleSwimmerLengthLesson: UpcomingLesson = futureLesson;

// Helper: produce a WeekAvailabilityResponse with a given set of slot
// states on the lesson's own day. Lets tests stamp "taken" or "selected"
// slots deterministically. `needsApproval` echoes the server flag that
// drives the "Jason will confirm this one" surfacing.
function weekResponseWithSlots(
  day: string,
  slots: Array<{ hhmm: string; state: "available" | "unavailable" }>,
  options: { needsApproval?: boolean } = {},
): WeekAvailabilityResponse {
  const [h0] = (slots[0]?.hhmm ?? "17:00").split(":").map(Number);
  const slotData = slots.map(({ hhmm, state }) => {
    const [hour, minute] = hhmm.split(":").map(Number);
    return {
      startsAt: `${day}T${String(hour ?? 0).padStart(2, "0")}:${String(minute ?? 0).padStart(2, "0")}:00.000Z`,
      state,
    };
  });
  return {
    days: Array.from({ length: 7 }, (_, index) => {
      const date = new Date(`${day}T12:00:00`);
      // Fill a Mon–Sun week with the same window around the lesson's day.
      date.setDate(date.getDate() - date.getDay() + 1 + index);
      const dateStr = date.toISOString().slice(0, 10);
      const isSameDay = dateStr === day;
      return {
        date: dateStr,
        dayState: "has_lesson" as const,
        openCount: isSameDay
          ? slots.filter((slot) => slot.state === "available").length
          : 0,
        totalCount: isSameDay ? slots.length : 0,
        teachingWindows: [
          {
            start: `${String(h0 ?? 16).padStart(2, "0")}:00`,
            end: `${String((h0 ?? 16) + 3).padStart(2, "0")}:00`,
          },
        ],
        slots: isSameDay ? slotData : [],
      };
    }),
    bookingMaxAdvanceWeeks: 10,
    needsApproval: options.needsApproval ?? false,
  } as unknown as WeekAvailabilityResponse;
}

async function renderPage(lesson = futureLesson) {
  await act(async () => {
    render(<RescheduleContent lesson={lesson} locations={locations} />);
  });
}

// ── Confirm gating ───────────────────────────────────────────────────────────

describe("RescheduleContent — Confirm gating", () => {
  it("disables both Confirm buttons until the parent picks a new time", async () => {
    await renderPage();
    const sidebar = screen.getByTestId("reschedule-confirm-sidebar");
    const phone = screen.getByTestId("reschedule-confirm-phone");
    expect(sidebar).toBeDisabled();
    expect(phone).toBeDisabled();
    expect(sidebar).toHaveTextContent("Confirm new time");
    expect(phone).toHaveTextContent("Confirm");
  });
});

// ── Pool & length disclosure ─────────────────────────────────────────────────

describe("RescheduleContent — Pool & length disclosure", () => {
  it("toggles aria-expanded and swaps Change ↔ Done when tapped", async () => {
    await renderPage();
    const toggle = screen.getByTestId("reschedule-change-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent("Change");
    expect(toggle).toHaveAttribute("aria-controls");

    await act(async () => {
      fireEvent.click(toggle);
    });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveTextContent("Done");

    // Panel is present and labelled by the trigger.
    const panelId = toggle.getAttribute("aria-controls") ?? "";
    const panel = document.getElementById(panelId);
    expect(panel).not.toBeNull();
    expect(panel?.getAttribute("aria-labelledby")).toBe(toggle.id);

    await act(async () => {
      fireEvent.click(toggle);
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent("Change");
  });
});

// ── Length change refetches + clears a stale pick ────────────────────────────

describe("RescheduleContent — changing length", () => {
  it("refetches availability for the new length and clears a previously-picked time", async () => {
    const LESSON_DAY = "2099-06-15";
    const slotIso = "2099-06-16T00:00:00.000Z"; // the lesson's own slot
    const weekFirst = weekResponseWithSlots(LESSON_DAY, [
      { hhmm: "17:00", state: "available" },
      { hhmm: "17:15", state: "available" },
      { hhmm: "17:30", state: "available" },
    ]);
    const fetchRange = vi.mocked(bookActions.fetchRangeAction);
    fetchRange.mockResolvedValue(weekFirst);

    await renderPage();

    // Click an available slot so the Confirm buttons go live.
    const openSlots = await screen.findAllByTestId("reschedule-slot-open");
    await act(async () => {
      fireEvent.click(openSlots[0]!);
    });
    expect(screen.getByTestId("reschedule-confirm-sidebar")).not.toBeDisabled();

    // Open the Pool & length card and switch to 45 min.
    await act(async () => {
      fireEvent.click(screen.getByTestId("reschedule-change-toggle"));
    });
    const fortyFive = screen.getByTestId("reschedule-length-45");
    fetchRange.mockClear();

    await act(async () => {
      fireEvent.click(fortyFive);
    });

    // Refetch fires with the new durationMinutes.
    expect(fetchRange).toHaveBeenCalledWith(
      expect.objectContaining({ durationMinutes: 45 }),
    );

    // The previously-picked time was cleared, so both Confirm buttons
    // go back to disabled.
    expect(screen.getByTestId("reschedule-confirm-sidebar")).toBeDisabled();
    expect(screen.getByTestId("reschedule-confirm-phone")).toBeDisabled();
    // Suppress unused-var lint: we only needed slotIso above to keep the
    // test anchored to the lesson's own slot; the fixture is enough.
    void slotIso;
  });
});

// ── Taken slots are disabled ─────────────────────────────────────────────────

describe("RescheduleContent — taken slots", () => {
  it("renders taken (unavailable) slots as aria-disabled radio options", async () => {
    const LESSON_DAY = "2099-06-15";
    const weekFirst = weekResponseWithSlots(LESSON_DAY, [
      { hhmm: "16:00", state: "unavailable" },
      { hhmm: "16:15", state: "available" },
    ]);
    vi.mocked(bookActions.fetchRangeAction).mockResolvedValue(weekFirst);

    await renderPage();

    const taken = await screen.findAllByTestId("reschedule-slot-taken");
    expect(taken.length).toBeGreaterThan(0);
    for (const node of taken) {
      expect(node.getAttribute("aria-disabled")).toBe("true");
      expect(node.getAttribute("role")).toBe("radio");
    }
  });
});

// ── Price note copy ──────────────────────────────────────────────────────────

describe("RescheduleContent — price note", () => {
  it("reads 'Same pool and length, so no change to the price.' at mount", async () => {
    await renderPage();
    const note = screen.getByTestId("reschedule-price-note");
    expect(note.textContent).toBe(
      "Same pool and length, so no change to the price.",
    );
  });

  it("switches to a '45 min adds $30.' copy when the parent changes length", async () => {
    vi.mocked(bookActions.findFirstAvailableDayAction).mockResolvedValue({
      firstAvailableDate: null,
      weekData: weekResponseWithSlots("2099-06-15", []),
    });
    await renderPage();
    await act(async () => {
      fireEvent.click(screen.getByTestId("reschedule-change-toggle"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("reschedule-length-45"));
    });
    const note = screen.getByTestId("reschedule-price-note");
    expect(note.textContent).toBe("45 min adds $30.00.");
  });
});

// ── Pending approval surfacing ───────────────────────────────────────────────

describe("RescheduleContent — pending approval", () => {
  it("shows 'Jason will confirm this one' pill in the TO box and the phone note once a time is picked", async () => {
    const LESSON_DAY = "2099-06-15";
    const weekFirst = weekResponseWithSlots(
      LESSON_DAY,
      [
        { hhmm: "17:00", state: "available" },
        { hhmm: "17:15", state: "available" },
      ],
      { needsApproval: true },
    );
    vi.mocked(bookActions.fetchRangeAction).mockResolvedValue(weekFirst);

    await renderPage();

    // Before a pick: no pill and no approval line.
    expect(
      screen.queryByTestId("reschedule-approval-pill-sidebar"),
    ).toBeNull();
    expect(screen.queryByTestId("reschedule-approval-note-phone")).toBeNull();

    const openSlots = await screen.findAllByTestId("reschedule-slot-open");
    await act(async () => {
      fireEvent.click(openSlots[0]!);
    });

    // After the pick: both surfaces show the approval copy.
    expect(
      screen.getByTestId("reschedule-approval-pill-sidebar"),
    ).toHaveTextContent("Jason will confirm this one");
    expect(
      screen.getByTestId("reschedule-approval-note-phone"),
    ).toHaveTextContent("Jason will confirm this one");
  });

  it("replaces the price note in the phone bar when nothing about the price changes", async () => {
    const LESSON_DAY = "2099-06-15";
    const weekFirst = weekResponseWithSlots(
      LESSON_DAY,
      [{ hhmm: "17:30", state: "available" }],
      { needsApproval: true },
    );
    vi.mocked(bookActions.fetchRangeAction).mockResolvedValue(weekFirst);

    await renderPage();
    const openSlots = await screen.findAllByTestId("reschedule-slot-open");
    await act(async () => {
      fireEvent.click(openSlots[0]!);
    });
    // Same length (no change), so the price line is swapped out for the
    // approval line.
    expect(screen.queryByTestId("reschedule-price-note-phone")).toBeNull();
    expect(
      screen.getByTestId("reschedule-approval-note-phone"),
    ).toBeInTheDocument();
  });

  it("stacks the price note and the approval line in the phone bar when the length changed", async () => {
    const LESSON_DAY = "2099-06-15";
    const weekFirst = weekResponseWithSlots(
      LESSON_DAY,
      [{ hhmm: "17:00", state: "available" }],
      { needsApproval: true },
    );
    const findFirst = vi.mocked(bookActions.findFirstAvailableDayAction);
    findFirst.mockResolvedValue({
      firstAvailableDate: LESSON_DAY,
      weekData: weekFirst,
    });
    vi.mocked(bookActions.fetchRangeAction).mockResolvedValue(weekFirst);

    await renderPage();

    // Length change first so the price copy becomes "45 min adds $30.00."
    await act(async () => {
      fireEvent.click(screen.getByTestId("reschedule-change-toggle"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("reschedule-length-45"));
    });
    // Close the panel, then pick an open slot.
    await act(async () => {
      fireEvent.click(screen.getByTestId("reschedule-change-toggle"));
    });
    const openSlots = await screen.findAllByTestId("reschedule-slot-open");
    await act(async () => {
      fireEvent.click(openSlots[0]!);
    });

    expect(screen.getByTestId("reschedule-price-note-phone")).toHaveTextContent(
      "45 min adds $30.00.",
    );
    expect(
      screen.getByTestId("reschedule-approval-note-phone"),
    ).toHaveTextContent("Jason will confirm this one");
  });
});

// ── Insufficient balance shortfall surfacing ──────────────────────────────────

describe("RescheduleContent — insufficient balance", () => {
  const LESSON_DAY = "2099-06-15";

  async function renderAndPickTime() {
    const weekFirst = weekResponseWithSlots(LESSON_DAY, [
      { hhmm: "17:00", state: "available" },
    ]);
    vi.mocked(bookActions.fetchRangeAction).mockResolvedValue(weekFirst);
    await renderPage();
    const openSlots = await screen.findAllByTestId("reschedule-slot-open");
    await act(async () => {
      fireEvent.click(openSlots[0]!);
    });
  }

  async function submitAndAwaitShortfall() {
    rescheduleActionMock.mockResolvedValueOnce({
      status: "insufficient_balance",
      balanceCents: 6_000,
      priceCents: 9_000,
      shortfallCents: 3_000,
    });
    // The hidden form holds the inputs the useActionState calls back with;
    // submitting it triggers the mocked action.
    const form = document.getElementById(
      "reschedule-confirm-form",
    ) as HTMLFormElement;
    await act(async () => {
      fireEvent.submit(form);
    });
  }

  it("shows the inline shortfall + Buy lessons link with the right amount on 422", async () => {
    await renderAndPickTime();
    await submitAndAwaitShortfall();

    // Sidebar block: single data-testid for the amount span so the
    // assertion can't drift when the surrounding copy changes.
    const sidebar = screen.getByTestId("reschedule-shortfall-sidebar");
    expect(sidebar).toHaveAttribute("role", "alert");
    expect(sidebar).toHaveTextContent("You need");
    expect(
      screen.getByTestId("reschedule-shortfall-amount-sidebar"),
    ).toHaveTextContent("$30.00");
    const sidebarLink = screen.getByTestId("reschedule-shortfall-link-sidebar");
    expect(sidebarLink).toHaveAttribute("href", "/account/balance");
    expect(sidebarLink).toHaveTextContent("Buy lessons");

    // Phone bar: same shape, one-line copy, link to /account/balance.
    expect(
      screen.getByTestId("reschedule-shortfall-amount-phone"),
    ).toHaveTextContent("$30.00");
    expect(
      screen.getByTestId("reschedule-shortfall-link-phone"),
    ).toHaveAttribute("href", "/account/balance");
  });

  it("hides the price note once the shortfall is on screen", async () => {
    await renderAndPickTime();
    // Before the shortfall, the price note renders in both surfaces.
    expect(screen.getByTestId("reschedule-price-note")).toBeInTheDocument();
    expect(screen.getByTestId("reschedule-price-note-phone")).toBeInTheDocument();

    await submitAndAwaitShortfall();

    expect(screen.queryByTestId("reschedule-price-note")).toBeNull();
    expect(screen.queryByTestId("reschedule-price-note-phone")).toBeNull();
  });

  it("keeps the selected time in the TO box so the parent can top up and come back", async () => {
    await renderAndPickTime();
    const sidebar = screen.getByTestId("reschedule-change-card");
    expect(within(sidebar).getAllByText(/Jun 15/).length).toBeGreaterThan(0);
    await submitAndAwaitShortfall();
    // Same TO box still present after the 422 round-trip.
    expect(within(sidebar).getAllByText(/Jun 15/).length).toBeGreaterThan(0);
  });

  it("disables both Confirm buttons while the shortfall is live", async () => {
    await renderAndPickTime();
    expect(screen.getByTestId("reschedule-confirm-sidebar")).not.toBeDisabled();
    expect(screen.getByTestId("reschedule-confirm-phone")).not.toBeDisabled();
    await submitAndAwaitShortfall();
    expect(screen.getByTestId("reschedule-confirm-sidebar")).toBeDisabled();
    expect(screen.getByTestId("reschedule-confirm-phone")).toBeDisabled();
  });
});

// ── Pool change refetches ────────────────────────────────────────────────────

describe("RescheduleContent — changing pool", () => {
  it("loads the same week for the new pool, without jumping to another day", async () => {
    const fetchRange = vi.mocked(bookActions.fetchRangeAction);
    fetchRange.mockResolvedValue(weekResponseWithSlots("2099-06-15", []));
    await renderPage();
    const firstCall = fetchRange.mock.calls[0]![0];
    await act(async () => {
      fireEvent.click(screen.getByTestId("reschedule-change-toggle"));
    });
    fetchRange.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`reschedule-pool-radio-${SECOND_POOL_ID}`));
    });
    expect(fetchRange).toHaveBeenCalledWith({ ...firstCall, locationId: SECOND_POOL_ID });
  });

  it("says a closed pool is closed and keeps it chosen", async () => {
    vi.mocked(bookActions.fetchRangeAction).mockResolvedValue(
      weekResponseWithSlots("2099-06-15", [{ hhmm: "17:00", state: "available" }]),
    );
    await act(async () => {
      render(
        <RescheduleContent
          lesson={futureLesson}
          locations={locations}
          oneOffClosures={[
            {
              id: "dddddddd-0000-0000-0000-000000000001",
              locationId: LOCATION_ID,
              startDate: "2099-06-15",
              endDate: "2099-06-15",
              reason: null,
            } as unknown as PoolClosure,
          ]}
        />,
      );
    });
    expect(screen.getByTestId("reschedule-pool-closed")).toHaveTextContent(
      "Egret Park is closed on Monday, Jun 15. Pick another day or pool.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Change pool" }));
    expect(screen.getByTestId(`reschedule-pool-radio-${LOCATION_ID}`)).toBeChecked();
  });
});

// ── Same time, new length or pool ────────────────────────────────────────────

describe("RescheduleContent — keeping the current time", () => {
  // The lesson's own start, 5:00 PM in Los Angeles.
  function weekWithCurrentTime(state: "available" | "unavailable"): WeekAvailabilityResponse {
    const week = weekResponseWithSlots("2099-06-15", []);
    const day = week.days.find((candidate) => candidate.date === "2099-06-15")!;
    day.slots = [
      { startsAt: futureLesson.startsAt, state },
      { startsAt: "2099-06-16T01:00:00.000Z", state: "available" },
    ];
    return week;
  }

  async function changeLengthTo45() {
    await act(async () => {
      fireEvent.click(screen.getByTestId("reschedule-change-toggle"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("reschedule-length-45"));
    });
  }

  it("lets the parent confirm a new length without picking a time", async () => {
    vi.mocked(bookActions.fetchRangeAction).mockResolvedValue(weekWithCurrentTime("available"));
    await renderPage();
    expect(screen.getByTestId("reschedule-slot-current")).toBeDisabled();
    await changeLengthTo45();

    const confirm = screen.getByTestId("reschedule-confirm-sidebar");
    expect(confirm).toBeEnabled();
    expect(confirm).toHaveTextContent("Confirm change");
    const form = document.getElementById("reschedule-confirm-form") as HTMLFormElement;
    expect(new FormData(form).get("newStartsAt")).toBe(futureLesson.startsAt);
    expect(new FormData(form).get("durationMinutes")).toBe("45");
  });

  it("asks for a new time when the current one doesn't fit", async () => {
    vi.mocked(bookActions.fetchRangeAction).mockResolvedValue(weekWithCurrentTime("unavailable"));
    await renderPage();
    await changeLengthTo45();
    expect(screen.getByTestId("reschedule-confirm-sidebar")).toBeDisabled();
    expect(screen.getByTestId("reschedule-change-card")).toHaveTextContent(
      "Your current time isn't open for this. Pick a new time.",
    );
  });

  it("checks the lesson's own day when the calendar is on another week", async () => {
    const fetchRange = vi.mocked(bookActions.fetchRangeAction);
    fetchRange.mockResolvedValue({ ...weekWithCurrentTime("available"), needsApproval: true });
    await renderPage();
    const lessonWeek = fetchRange.mock.calls[0]![0].date;
    const otherWeek = weekResponseWithSlots("2099-06-22", []);
    fetchRange.mockImplementation(async (input) =>
      input.date === lessonWeek
        ? { ...weekWithCurrentTime("available"), needsApproval: true }
        : otherWeek,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    });
    await changeLengthTo45();
    expect(screen.getByTestId("reschedule-confirm-sidebar")).toBeEnabled();
    expect(screen.getByTestId("reschedule-change-card")).toHaveTextContent(/Jason will confirm/);
  });

  it("doesn't preselect a paid change when the lesson's length isn't bookable", async () => {
    vi.mocked(bookActions.fetchRangeAction).mockResolvedValue(weekWithCurrentTime("available"));
    await renderPage({
      ...futureLesson,
      durationMinutes: 30,
      swimmers: [
        { swimmerId: "aaaaaaaa-0000-0000-0000-000000000001", firstName: "Alex", lastName: "S" },
        { swimmerId: "aaaaaaaa-0000-0000-0000-000000000002", firstName: "Sam", lastName: "S" },
        { swimmerId: "aaaaaaaa-0000-0000-0000-000000000003", firstName: "Kit", lastName: "S" },
      ],
    });
    expect(screen.getByTestId("reschedule-confirm-sidebar")).toBeDisabled();
  });

  it("prices each length from what the lesson was charged, and hides prices on a free one", async () => {
    await renderPage({ ...futureLesson, chargeAmountCents: 4000 });
    await act(async () => {
      fireEvent.click(screen.getByTestId("reschedule-change-toggle"));
    });
    expect(screen.getByTestId("reschedule-length-60")).toHaveTextContent("$80");
    cleanup();
    await renderPage({ ...futureLesson, chargeAmountCents: null });
    await act(async () => {
      fireEvent.click(screen.getByTestId("reschedule-change-toggle"));
    });
    expect(screen.getByTestId("reschedule-length-60").textContent).toBe("60 min");
  });

  it("moves between open times with the arrow keys", async () => {
    const week = weekWithCurrentTime("unavailable");
    week.days
      .find((day) => day.date === "2099-06-15")!
      .slots.push({ startsAt: "2099-06-16T02:00:00.000Z", state: "available" });
    vi.mocked(bookActions.fetchRangeAction).mockResolvedValue(week);
    await renderPage();
    const [first, second] = screen.getAllByTestId("reschedule-slot-open");
    expect(first).toHaveAttribute("tabindex", "0");
    expect(second).toHaveAttribute("tabindex", "-1");
    fireEvent.click(first!);
    fireEvent.keyDown(first!, { key: "ArrowRight" });
    expect(second).toHaveAttribute("aria-checked", "true");
    expect(second).toHaveFocus();
  });
});

// ── Moved-lesson excludes itself in availability (regression) ────────────────

describe("RescheduleContent — excludeLessonId", () => {
  it("passes excludeLessonId to fetchRangeAction on mount", async () => {
    const fetchRange = vi.mocked(bookActions.fetchRangeAction);
    fetchRange.mockResolvedValue(null);
    await renderPage();
    expect(fetchRange).toHaveBeenCalledWith(
      expect.objectContaining({ excludeLessonId: LESSON_ID }),
    );
  });
});

// ── Pre-existing BookingConfirmDialog guard (unrelated to reschedule UI) ─────

describe("from/to modal after reschedule", () => {
  it("shows Rescheduled badge and From/To rows when movedFrom is provided", () => {
    const OLD_STARTS_AT = "2099-06-16T00:00:00.000Z";
    const rescheduledLesson: UpcomingLesson = {
      ...singleSwimmerLengthLesson,
      startsAt: "2099-06-18T01:00:00.000Z",
    };

    render(
      <BookingConfirmDialog lesson={rescheduledLesson} isRescheduled movedFrom={OLD_STARTS_AT} />,
    );

    expect(screen.getByText("Rescheduled")).toBeInTheDocument();
    expect(screen.getByText("Your lesson has been moved.")).toBeInTheDocument();
    expect(screen.getByText("From")).toBeInTheDocument();
    expect(screen.getByText("To")).toBeInTheDocument();
  });

  it("shows Confirmed badge and When row when no movedFrom", () => {
    render(<BookingConfirmDialog lesson={singleSwimmerLengthLesson} />);

    expect(screen.getByText("Confirmed")).toBeInTheDocument();
    expect(screen.getByText("You are all set!")).toBeInTheDocument();
    expect(screen.getByText("When")).toBeInTheDocument();
    expect(screen.queryByText("From")).not.toBeInTheDocument();
  });
});

describe("getMondayOfWeek helper", () => {
  it("returns the Monday of the given week", () => {
    expect(getMondayOfWeek("2026-10-16")).toBe("2026-10-12");
  });
});

// ── Current lesson date check (stayed from prior tests) ──────────────────────

describe("isCurrentSlot semantics (pure helper check)", () => {
  function toMinutes(hhmm: string): number {
    const [hour, minute] = hhmm.split(":").map(Number);
    return (hour ?? 0) * 60 + (minute ?? 0);
  }
  function isCurrentSlot(
    rowHHMM: string,
    startHHMM: string,
    durationMinutes: number,
  ): boolean {
    const rowMin = toMinutes(rowHHMM);
    const startMin = toMinutes(startHHMM);
    return rowMin >= startMin && rowMin < startMin + durationMinutes;
  }

  it("30-min lesson at 17:00 covers 17:00 and 17:15 but not 17:30", () => {
    expect(isCurrentSlot("17:00", "17:00", 30)).toBe(true);
    expect(isCurrentSlot("17:15", "17:00", 30)).toBe(true);
    expect(isCurrentSlot("17:30", "17:00", 30)).toBe(false);
  });
  it("45-min lesson at 16:00 covers three rows", () => {
    expect(isCurrentSlot("16:00", "16:00", 45)).toBe(true);
    expect(isCurrentSlot("16:15", "16:00", 45)).toBe(true);
    expect(isCurrentSlot("16:30", "16:00", 45)).toBe(true);
    expect(isCurrentSlot("16:45", "16:00", 45)).toBe(false);
  });
});

// Silence unused-var warnings while keeping the imports ready for future
// expansion. `within` is handy for the slot-group tests above.
void within;
