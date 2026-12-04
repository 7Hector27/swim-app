import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
  vi.clearAllMocks();
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/coach/availability",
}));

const mockCreateSeason = vi.fn();
const mockPatchSeason = vi.fn();
const mockDeleteSeason = vi.fn();
const mockCopyNextYear = vi.fn();
const mockCreateOverride = vi.fn();
const mockPatchOverride = vi.fn();
const mockDeleteOverride = vi.fn();
const mockFetchPreview = vi.fn();

const mockPatchConfig = vi.fn();

vi.mock("@/content/CoachAvailabilityContent/actions", () => ({
  createSeasonAction: (...args: unknown[]) => mockCreateSeason(...args),
  patchSeasonAction: (...args: unknown[]) => mockPatchSeason(...args),
  deleteSeasonAction: (...args: unknown[]) => mockDeleteSeason(...args),
  copyNextYearAction: (...args: unknown[]) => mockCopyNextYear(...args),
  createOverrideAction: (...args: unknown[]) => mockCreateOverride(...args),
  patchOverrideAction: (...args: unknown[]) => mockPatchOverride(...args),
  deleteOverrideAction: (...args: unknown[]) => mockDeleteOverride(...args),
  fetchAvailabilityPreviewAction: (...args: unknown[]) => mockFetchPreview(...args),
  patchAvailabilityConfigAction: (...args: unknown[]) => mockPatchConfig(...args),
  fetchSeasonsAction: () => Promise.resolve({ ok: true, data: [] }),
}));

import CoachAvailabilityContent from "../content/CoachAvailabilityContent/CoachAvailabilityContent";
import type {
  AvailabilityConfig,
  AvailabilityOverride,
  AvailabilityPreviewResponse,
  SeasonWithIsCurrent,
} from "@swim-app/shared";
import { isCoachLinkActive } from "../components/CoachNav/CoachNav";

const TODAY = "2026-10-20";
const WEEK_START = "2026-10-19";

function season(partial: Partial<SeasonWithIsCurrent>): SeasonWithIsCurrent {
  return {
    id: "season-1",
    name: "Season",
    startDate: "2026-09-15",
    endDate: "2099-12-31",
    teachesDays: [1, 2, 3, 4, 5, 6, 7],
    weekdayStartTime: "15:00",
    weekdayEndTime: "18:30",
    weekendStartTime: "15:00",
    weekendEndTime: "18:30",
    startsAtDst: false,
    isCurrent: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  };
}

function override(partial: Partial<AvailabilityOverride>): AvailabilityOverride {
  return {
    id: "override-1",
    kind: "day_off",
    startDate: "2026-10-24",
    endDate: "2026-10-24",
    startTime: null,
    endTime: null,
    note: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    ...partial,
  };
}

const baseConfig: AvailabilityConfig = {
  id: "00000000-0000-0000-0000-000000000001",
  maxDailyLessonMinutes: 240,
  bookingMinAdvanceHours: 16,
  bookingMaxAdvanceWeeks: 10,
  defaultTeachesDays: [2, 3, 4, 5],
  defaultStartTime: "16:00",
  defaultEndTime: "20:00",
};

const basePreview: AvailabilityPreviewResponse = {
  days: [
    {
      date: "2026-10-19",
      state: "open",
      windows: [{ start: "15:00", end: "18:30" }],
    },
    {
      date: "2026-10-20",
      state: "open",
      windows: [{ start: "15:00", end: "18:30" }],
    },
    { date: "2026-10-21", state: "open", windows: [{ start: "15:00", end: "18:30" }] },
    { date: "2026-10-22", state: "open", windows: [{ start: "15:00", end: "18:30" }] },
    { date: "2026-10-23", state: "open", windows: [{ start: "15:00", end: "18:30" }] },
    { date: "2026-10-24", state: "closed", windows: [] },
    { date: "2026-10-25", state: "open", windows: [{ start: "15:00", end: "18:30" }] },
  ],
};

function renderPage(overrides: {
  seasons?: SeasonWithIsCurrent[];
  overrides?: AvailabilityOverride[];
  preview?: AvailabilityPreviewResponse;
  config?: AvailabilityConfig;
} = {}) {
  const seasons = overrides.seasons ?? [
    season({ id: "s-oct", name: "Mid-Oct", startDate: "2026-10-15", isCurrent: true }),
    season({
      id: "s-nov",
      name: "Nov",
      startDate: "2026-11-01",
      weekdayStartTime: "14:30",
      weekdayEndTime: "17:30",
      weekendStartTime: "13:00",
      weekendEndTime: "17:30",
    }),
  ];
  return render(
    <CoachAvailabilityContent
      initialSeasons={seasons}
      initialOverrides={overrides.overrides ?? []}
      initialBlockedTimes={[]}
      initialPreview={overrides.preview ?? basePreview}
      initialWeekStart={WEEK_START}
      initialConfig={overrides.config ?? baseConfig}
      today={TODAY}
    />,
  );
}

describe("CoachAvailabilityContent — seasons table", () => {
  it("renders seasons in start-date order with Now on the current season", () => {
    renderPage();
    // Exclude gap rows (identified by "Default hours" text).
    const rows = screen
      .getAllByRole("row")
      .slice(1)
      .filter((row) => !row.textContent?.includes("Default hours"));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Mid-Oct");
    expect(rows[0]).toHaveTextContent("Now");
    expect(rows[1]).toHaveTextContent("Nov");
    expect(rows[1]).not.toHaveTextContent("Now");
  });

  it("marks the weekend start when it differs from the weekday start", () => {
    renderPage();
    // Nov row differs (14:30 weekday vs 13:00 weekend); Mid-Oct does not.
    expect(screen.getByLabelText("Weekend start differs from weekdays")).toBeInTheDocument();
  });

  it("opens the add-season modal and submits a new season", async () => {
    mockCreateSeason.mockResolvedValue({
      ok: true,
      data: {
        season: season({
          id: "s-new",
          name: "Early Dec",
          startDate: "2026-12-01",
          isCurrent: false,
        }),
        warnings: [],
      },
    });
    mockFetchPreview.mockResolvedValue({ ok: true, data: basePreview });
    renderPage();

    fireEvent.click(screen.getAllByRole("button", { name: /\+ Add season/ })[0]!);

    const nameInput = await screen.findByLabelText("Name");
    expect(nameInput).toBeInTheDocument();

    // Scope to the season form dialog to avoid collisions with other dialogs on page.
    const dialog = nameInput.closest("dialog") as HTMLDialogElement;
    const inDialog = within(dialog);

    fireEvent.change(nameInput, { target: { value: "Early Dec" } });
    fireEvent.change(inDialog.getByLabelText("Start date"), { target: { value: "2026-12-01" } });
    fireEvent.change(inDialog.getByLabelText("End date"), { target: { value: "2026-12-31" } });
    // Default teaching days are Tue–Fri (weekdays only), so only the weekday section is visible.
    fireEvent.change(inDialog.getByLabelText("Start"), { target: { value: "14:30" } });
    fireEvent.change(inDialog.getByLabelText("End"), { target: { value: "17:30" } });

    fireEvent.click(inDialog.getByRole("button", { name: "Add season" }));

    await waitFor(() => expect(mockCreateSeason).toHaveBeenCalledTimes(1));
    expect(mockCreateSeason).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Early Dec", startDate: "2026-12-01" }),
    );
    await waitFor(() => expect(screen.getByText("Early Dec")).toBeInTheDocument());
  });

  it("adding a future season keeps the current season marked Now", async () => {
    // Server returns the new (future) season with isCurrent: false; the client
    // must re-derive isCurrent locally so Mid-Oct stays flagged as Now.
    mockCreateSeason.mockResolvedValue({
      ok: true,
      data: {
        season: season({
          id: "s-new",
          name: "Early Dec",
          startDate: "2026-12-01",
          isCurrent: false,
        }),
        warnings: [],
      },
    });
    mockFetchPreview.mockResolvedValue({ ok: true, data: basePreview });
    renderPage();

    fireEvent.click(screen.getAllByRole("button", { name: /\+ Add season/ })[0]!);
    const addName = await screen.findByLabelText("Name");
    const addDialog = addName.closest("dialog") as HTMLDialogElement;
    const inAddDialog = within(addDialog);
    fireEvent.change(addName, { target: { value: "Early Dec" } });
    fireEvent.change(inAddDialog.getByLabelText("Start date"), { target: { value: "2026-12-01" } });
    fireEvent.change(inAddDialog.getByLabelText("End date"), { target: { value: "2026-12-31" } });
    fireEvent.change(inAddDialog.getByLabelText("Start"), { target: { value: "14:30" } });
    fireEvent.change(inAddDialog.getByLabelText("End"), { target: { value: "17:30" } });

    fireEvent.click(inAddDialog.getByRole("button", { name: "Add season" }));

    await waitFor(() => expect(screen.getByText("Early Dec")).toBeInTheDocument());

    const rows = screen
      .getAllByRole("row")
      .slice(1)
      .filter((row) => !row.textContent?.includes("Default hours"));
    const midOctRow = rows.find((row) => row.textContent?.includes("Mid-Oct"));
    const earlyDecRow = rows.find((row) => row.textContent?.includes("Early Dec"));
    expect(midOctRow).toHaveTextContent("Now");
    expect(earlyDecRow).not.toHaveTextContent("Now");
  });

  it("surfaces the impact warning modal when creating a season returns warnings", async () => {
    mockCreateSeason.mockResolvedValue({
      ok: true,
      data: {
        season: season({
          id: "s-new",
          name: "Early Dec",
          startDate: "2026-12-01",
          isCurrent: false,
        }),
        warnings: [
          {
            lessonId: "lesson-1",
            startsAt: "2026-12-02T22:00:00.000Z",
            reason: "outside_hours",
            swimmerFirstNames: ["Mia"],
            poolName: "Egret Park",
          },
        ],
      },
    });
    mockFetchPreview.mockResolvedValue({ ok: true, data: basePreview });
    renderPage();

    fireEvent.click(screen.getAllByRole("button", { name: /\+ Add season/ })[0]!);
    const warnName = await screen.findByLabelText("Name");
    const warnDialog = warnName.closest("dialog") as HTMLDialogElement;
    const inWarnDialog = within(warnDialog);
    fireEvent.change(warnName, { target: { value: "Early Dec" } });
    fireEvent.change(inWarnDialog.getByLabelText("Start date"), { target: { value: "2026-12-01" } });
    fireEvent.change(inWarnDialog.getByLabelText("End date"), { target: { value: "2026-12-31" } });
    fireEvent.change(inWarnDialog.getByLabelText("Start"), { target: { value: "14:30" } });
    fireEvent.change(inWarnDialog.getByLabelText("End"), { target: { value: "17:30" } });

    fireEvent.click(inWarnDialog.getByRole("button", { name: "Add season" }));

    await waitFor(() => expect(mockCreateSeason).toHaveBeenCalled());
    const warningDialog = await screen.findByRole("heading", {
      name: /booked lesson/i,
      hidden: true,
    });
    expect(warningDialog).toBeInTheDocument();
    expect(screen.getByText(/Mia/)).toBeInTheDocument();
    expect(screen.getByText(/Egret Park/)).toBeInTheDocument();
  });

  it("closes the confirm dialog and removes the row when delete succeeds with no warnings", async () => {
    mockDeleteSeason.mockResolvedValue({ ok: true, data: { warnings: [] } });
    mockFetchPreview.mockResolvedValue({ ok: true, data: basePreview });
    renderPage();

    const table = screen.getByRole("table");
    expect(within(table).getByText("Mid-Oct")).toBeInTheDocument();

    fireEvent.click(within(table).getByRole("button", { name: "Delete Mid-Oct" }));

    const confirmButton = await screen.findByRole("button", { name: "Delete", hidden: true });
    const confirmDialog = confirmButton.closest("dialog");
    expect(confirmDialog).toHaveAttribute("open");
    fireEvent.click(confirmButton);

    await waitFor(() => expect(mockDeleteSeason).toHaveBeenCalledWith("s-oct"));
    await waitFor(() => expect(confirmDialog).not.toHaveAttribute("open"));
    expect(within(table).queryByText("Mid-Oct")).not.toBeInTheDocument();
    // The other seeded season should still be in the table.
    expect(within(table).getByText("Nov")).toBeInTheDocument();
  });

  it("deletes a season through the confirm dialog and surfaces impact warnings", async () => {
    mockDeleteSeason.mockResolvedValue({
      ok: true,
      data: {
        warnings: [
          {
            lessonId: "lesson-1",
            startsAt: "2026-10-24T22:00:00.000Z",
            reason: "day_closed",
            swimmerFirstNames: ["Ava", "Max"],
            poolName: "Egret Park",
          },
        ],
      },
    });
    mockFetchPreview.mockResolvedValue({ ok: true, data: basePreview });
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Delete Mid-Oct" }));

    // ConfirmDialog opens — click its Delete button.
    const confirmButton = await screen.findByRole("button", { name: "Delete", hidden: true });
    fireEvent.click(confirmButton);

    await waitFor(() => expect(mockDeleteSeason).toHaveBeenCalled());
    const warningDialog = await screen.findByRole("heading", {
      name: /booked lesson/i,
      hidden: true,
    });
    expect(warningDialog).toBeInTheDocument();
    expect(screen.getByText(/Ava and Max/)).toBeInTheDocument();
    expect(screen.getByText(/Egret Park/)).toBeInTheDocument();
  });
});

describe("CoachAvailabilityContent — edit season", () => {
  it("edit button opens the form prefilled with the season's data", async () => {
    renderPage();
    const table = screen.getByRole("table");
    fireEvent.click(within(table).getByRole("button", { name: "Edit Mid-Oct" }));

    const nameInput = (await screen.findByLabelText("Name")) as HTMLInputElement;
    expect(nameInput.value).toBe("Mid-Oct");

    const dialog = nameInput.closest("dialog") as HTMLDialogElement;
    const inDialog = within(dialog);
    expect((inDialog.getByLabelText("Start date") as HTMLInputElement).value).toBe("2026-10-15");
    expect(inDialog.getByRole("heading", { name: "Edit season" })).toBeInTheDocument();
    expect(inDialog.getByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  it("saving an edited season updates the row in the table", async () => {
    mockPatchSeason.mockResolvedValue({
      ok: true,
      data: {
        season: season({ id: "s-oct", name: "Mid-Oct Revised", startDate: "2026-10-15", isCurrent: true }),
        warnings: [],
      },
    });
    mockFetchPreview.mockResolvedValue({ ok: true, data: basePreview });
    renderPage();

    const table = screen.getByRole("table");
    fireEvent.click(within(table).getByRole("button", { name: "Edit Mid-Oct" }));

    const nameInput = (await screen.findByLabelText("Name")) as HTMLInputElement;
    const dialog = nameInput.closest("dialog") as HTMLDialogElement;
    const inDialog = within(dialog);

    fireEvent.change(nameInput, { target: { value: "Mid-Oct Revised" } });
    fireEvent.click(inDialog.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(mockPatchSeason).toHaveBeenCalledWith(
        "s-oct",
        expect.objectContaining({ name: "Mid-Oct Revised" }),
      ),
    );
    await waitFor(() =>
      expect(within(table).getByText("Mid-Oct Revised")).toBeInTheDocument(),
    );
  });

  it("shows a validation error in the form when all teaching days are deselected", async () => {
    renderPage();
    const table = screen.getByRole("table");
    fireEvent.click(within(table).getByRole("button", { name: "Edit Mid-Oct" }));

    const nameInput = await screen.findByLabelText("Name");
    const dialog = nameInput.closest("dialog") as HTMLDialogElement;
    const inDialog = within(dialog);

    for (const day of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) {
      fireEvent.click(inDialog.getByRole("button", { name: day }));
    }
    fireEvent.click(inDialog.getByRole("button", { name: "Save" }));

    expect(
      inDialog.getByText("Pick at least one day Jason teaches this season."),
    ).toBeInTheDocument();
    expect(mockPatchSeason).not.toHaveBeenCalled();
  });

  it("surfaces the impact warning modal when editing a season returns warnings", async () => {
    mockPatchSeason.mockResolvedValue({
      ok: true,
      data: {
        season: season({ id: "s-oct", name: "Mid-Oct", startDate: "2026-10-15", isCurrent: true }),
        warnings: [
          {
            lessonId: "lesson-1",
            startsAt: "2026-10-20T22:00:00.000Z",
            reason: "outside_hours",
            swimmerFirstNames: ["Lily"],
            poolName: "Sunrise Pool",
          },
        ],
      },
    });
    mockFetchPreview.mockResolvedValue({ ok: true, data: basePreview });
    renderPage();

    const table = screen.getByRole("table");
    fireEvent.click(within(table).getByRole("button", { name: "Edit Mid-Oct" }));

    const nameInput = await screen.findByLabelText("Name");
    const dialog = nameInput.closest("dialog") as HTMLDialogElement;
    const inDialog = within(dialog);

    fireEvent.click(inDialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(mockPatchSeason).toHaveBeenCalled());
    const warningHeading = await screen.findByRole("heading", {
      name: /booked lesson/i,
      hidden: true,
    });
    expect(warningHeading).toBeInTheDocument();
    expect(screen.getByText(/Lily/)).toBeInTheDocument();
    expect(screen.getByText(/Sunrise Pool/)).toBeInTheDocument();
  });

  it("shows the correct year range in the desktop seasons heading", () => {
    renderPage({
      seasons: [
        season({ id: "s1", name: "Fall", startDate: "2026-10-01", endDate: "2026-12-31" }),
        season({ id: "s2", name: "Winter", startDate: "2026-12-15", endDate: "2027-01-31" }),
      ],
    });
    expect(screen.getByRole("heading", { name: "2026 to 27 seasons" })).toBeInTheDocument();
  });
});

describe("CoachAvailabilityContent — copy to next year", () => {
  it("prompts, calls the route, shows inserted count", async () => {
    mockCopyNextYear.mockResolvedValue({
      ok: true,
      data: { inserted: [season({ id: "n1", startDate: "2027-10-15" }), season({ id: "n2", startDate: "2027-11-01" })] },
    });
    mockFetchPreview.mockResolvedValue({ ok: true, data: basePreview });
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /Copy to 2027/ }));
    const confirmButton = await screen.findByRole("button", { name: "Copy seasons", hidden: true });
    fireEvent.click(confirmButton);

    await waitFor(() => expect(mockCopyNextYear).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByText(/Added 2 seasons for/)).toBeInTheDocument(),
    );
  });
});

describe("CoachAvailabilityContent — week preview", () => {
  it("renders 7 cells and shows Day off for closed dates", () => {
    renderPage();
    const previewHeadings = screen.getAllByText("What parents see");
    expect(previewHeadings.length).toBeGreaterThan(0);
    expect(screen.getAllByText("Day off").length).toBeGreaterThan(0);
  });
});

describe("CoachAvailabilityContent — overrides", () => {
  it("shows a friendly message when the API returns override_conflict", async () => {
    mockCreateOverride.mockResolvedValue({ ok: false, status: 422, code: "override_conflict" });
    mockFetchPreview.mockResolvedValue({ ok: true, data: basePreview });
    renderPage({ overrides: [override({})] });

    // Two "Add" buttons exist (phone card + desktop section); click the first.
    fireEvent.click(
      screen.getAllByRole("button", { name: /\+ Add a day off or custom hours/ })[0]!,
    );

    fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2026-10-24" } });
    fireEvent.click(screen.getByRole("button", { name: "Save change", hidden: true }));

    await waitFor(() => expect(mockCreateOverride).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByText("This override overlaps an existing one.")).toBeInTheDocument(),
    );
  });

  it("deletes an override through the confirm dialog", async () => {
    mockDeleteOverride.mockResolvedValue({ ok: true, data: { warnings: [] } });
    mockFetchPreview.mockResolvedValue({ ok: true, data: basePreview });
    renderPage({ overrides: [override({ note: "Vacation" })] });

    // Two delete buttons exist (phone card + desktop section); click the first.
    fireEvent.click(screen.getAllByRole("button", { name: "Delete one-off change" })[0]!);

    const confirmButton = await screen.findByRole("button", { name: "Delete", hidden: true });
    fireEvent.click(confirmButton);

    await waitFor(() => expect(mockDeleteOverride).toHaveBeenCalledWith("override-1"));
  });

  it("edits an override: opens pre-populated, calls patchOverride, surfaces warnings", async () => {
    const existing = override({
      id: "override-1",
      kind: "custom_hours",
      startDate: "2026-10-24",
      endDate: "2026-10-24",
      startTime: "16:00",
      endTime: "18:00",
      note: "Short day",
    });

    mockPatchOverride.mockResolvedValue({
      ok: true,
      data: {
        override: { ...existing, endTime: "19:00", note: "Later today" },
        warnings: [
          {
            lessonId: "lesson-2",
            startsAt: "2026-10-24T23:30:00.000Z",
            reason: "outside_hours",
            swimmerFirstNames: ["Noah"],
            poolName: "Lincoln Pool",
          },
        ],
      },
    });
    mockFetchPreview.mockResolvedValue({ ok: true, data: basePreview });
    renderPage({ overrides: [existing] });

    // Two edit buttons exist (phone card + desktop section); click the first.
    fireEvent.click(screen.getAllByRole("button", { name: "Edit one-off change" })[0]!);

    const title = await screen.findByRole("heading", {
      name: /Edit one-off change/i,
      hidden: true,
    });
    expect(title).toBeInTheDocument();
    const dialog = title.closest("dialog") as HTMLDialogElement;
    const inDialog = within(dialog);

    // Pre-populated values.
    const startTime = inDialog.getByLabelText("Starts") as HTMLInputElement;
    const endTime = inDialog.getByLabelText("Ends") as HTMLInputElement;
    expect(startTime.value).toBe("16:00");
    expect(endTime.value).toBe("18:00");

    fireEvent.change(endTime, { target: { value: "19:00" } });
    fireEvent.click(inDialog.getByRole("button", { name: "Save change", hidden: true }));

    await waitFor(() => expect(mockPatchOverride).toHaveBeenCalledTimes(1));
    expect(mockPatchOverride).toHaveBeenCalledWith(
      "override-1",
      expect.objectContaining({ kind: "custom_hours", endTime: "19:00" }),
    );

    const warningDialog = await screen.findByRole("heading", {
      name: /booked lesson/i,
      hidden: true,
    });
    expect(warningDialog).toBeInTheDocument();
    expect(screen.getByText(/Noah/)).toBeInTheDocument();
    expect(screen.getByText(/Lincoln Pool/)).toBeInTheDocument();
  });
});

describe("CoachAvailabilityContent — phone layout", () => {
  it("renders all four sections without tab controls", () => {
    renderPage();
    // Tabs are gone — no pressed tab buttons
    expect(screen.queryByRole("button", { name: "Seasons", pressed: true })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "One-off changes" })).not.toBeInTheDocument();
    // Seasons card heading and current-season edit button are present
    expect(screen.getByRole("heading", { name: "Seasons" })).toBeInTheDocument();
    // Both phone card and desktop table render an "Edit Mid-Oct" button.
    expect(screen.getAllByRole("button", { name: "Edit Mid-Oct" }).length).toBeGreaterThan(0);
    // One-off changes heading present
    const offHeadings = screen.getAllByRole("heading", { name: "One-off changes" });
    expect(offHeadings.length).toBeGreaterThanOrEqual(1);
    // Week preview present
    expect(screen.getAllByText("What parents see").length).toBeGreaterThanOrEqual(1);
  });
});

describe("CoachAvailabilityContent — robustness", () => {
  it("renders without crashing when a season has an empty endDate", () => {
    // Guards against stale API responses missing end_date.
    renderPage({
      seasons: [season({ endDate: "" as string })],
    });
    expect(screen.getAllByText("Season").length).toBeGreaterThan(0);
  });

  it("does not show the after-end-date helper text while end date is partially typed", async () => {
    renderPage();
    fireEvent.click(screen.getAllByRole("button", { name: /\+ Add season/ })[0]!);
    const endDateInput = await screen.findByLabelText("End date");
    fireEvent.change(endDateInput, { target: { value: "2026-12" } });
    expect(screen.queryByText(/After/)).not.toBeInTheDocument();
  });
});

describe("CoachNav active-state", () => {
  it("marks Availability active on /coach/availability and subpaths", () => {
    expect(isCoachLinkActive("/coach/availability", "/coach/availability")).toBe(true);
    expect(isCoachLinkActive("/coach/availability", "/coach/availability/edit")).toBe(true);
    expect(isCoachLinkActive("/coach/availability", "/coach/schedule")).toBe(false);
  });
});
