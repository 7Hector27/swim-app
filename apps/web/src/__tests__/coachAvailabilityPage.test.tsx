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
  // Delete-from-modal does a dry-run against the API first so warnings
  // render before confirm is enabled. Each test can override with its own
  // warnings; the default is an empty list so the confirm button enables.
  mockFetchSeasonDeleteImpact.mockResolvedValue({
    ok: true,
    data: { warnings: [] },
  });
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/coach/availability",
  useSearchParams: () => new URLSearchParams(),
}));

const mockCreateSeason = vi.fn();
const mockPatchSeason = vi.fn();
const mockDeleteSeason = vi.fn();
const mockFetchSeasonDeleteImpact = vi.fn();
const mockCreateOverride = vi.fn();
const mockPatchOverride = vi.fn();
const mockDeleteOverride = vi.fn();
const mockFetchPreview = vi.fn();

const mockPatchConfig = vi.fn();

vi.mock("@/content/CoachAvailabilityContent/actions", () => ({
  createSeasonAction: (...args: unknown[]) => mockCreateSeason(...args),
  patchSeasonAction: (...args: unknown[]) => mockPatchSeason(...args),
  deleteSeasonAction: (...args: unknown[]) => mockDeleteSeason(...args),
  fetchSeasonDeleteImpactAction: (...args: unknown[]) =>
    mockFetchSeasonDeleteImpact(...args),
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
  maxFamilyPoolDriveMinutes: 30,
  driveTimeBufferMinutes: 10,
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
  today?: string;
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
      today={overrides.today ?? TODAY}
    />,
  );
}

// Helpers for the new Seasons card layout. Each season renders as a button
// (whole-card click = edit). The Seasons section has its own "Add" link that
// opens the add-season modal, and the hero-level "+ Add time off" is a
// different button (opens the override modal), so we scope by the heading.
function seasonsSection(): HTMLElement {
  const heading = screen.getByRole("heading", { name: "Seasons" });
  const section = heading.closest("section");
  if (!section) throw new Error("Seasons section not found");
  return section as HTMLElement;
}

function openAddSeason() {
  const section = seasonsSection();
  const inSection = within(section);
  fireEvent.click(inSection.getByRole("button", { name: /Add season for/ }));
}

function openEditSeason(name: string) {
  fireEvent.click(screen.getByRole("button", { name: `Edit ${name}` }));
}

describe("CoachAvailabilityContent — seasons list", () => {
  it("renders every seeded season by name", () => {
    renderPage();
    expect(seasonsSection().textContent).toContain("Mid-Oct");
    expect(seasonsSection().textContent).toContain("Nov");
  });

  it("shows the weekend hour line only when the season teaches weekends", () => {
    renderPage({
      seasons: [
        season({
          id: "with-sat",
          name: "With Sat",
          teachesDays: [1, 2, 3, 4, 5, 6],
          weekdayStartTime: "15:00",
          weekdayEndTime: "19:00",
          weekendStartTime: "09:00",
          weekendEndTime: "13:00",
        }),
      ],
    });
    // The hour-group labels use the actual run of days ("Mon to Fri" for
    // a 5-day contiguous run, "Sat" for the single Saturday). Scope to the
    // Seasons card because WeekPreview also renders day letters.
    const section = within(seasonsSection());
    expect(section.getByText("Mon to Fri")).toBeInTheDocument();
    expect(section.getByText("Sat")).toBeInTheDocument();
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

    openAddSeason();

    const nameInput = await screen.findByLabelText("Name");
    expect(nameInput).toBeInTheDocument();
    const dialog = nameInput.closest("dialog") as HTMLDialogElement;
    const inDialog = within(dialog);

    fireEvent.change(nameInput, { target: { value: "Early Dec" } });
    fireEvent.change(inDialog.getAllByLabelText("Starts")[0]!, {
      target: { value: "2026-12-01" },
    });
    fireEvent.change(inDialog.getAllByLabelText("Ends")[0]!, {
      target: { value: "2026-12-31" },
    });
    // Default teaching days are Tue–Fri (weekdays only), so only the
    // weekday hour box is visible. Its Starts/Ends TimeSelects live
    // inside the "Mon to Fri" HourBox — two Starts+Ends pairs exist
    // (date and hour), scope by the hour section label.
    const starts = inDialog.getAllByLabelText("Starts")[1]!;
    const ends = inDialog.getAllByLabelText("Ends")[1]!;
    fireEvent.change(starts, { target: { value: "14:30" } });
    fireEvent.change(ends, { target: { value: "17:30" } });

    fireEvent.click(inDialog.getAllByRole("button", { name: /Save season/ })[0]!);

    await waitFor(() => expect(mockCreateSeason).toHaveBeenCalledTimes(1));
    expect(mockCreateSeason).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Early Dec", startDate: "2026-12-01" }),
    );
    await waitFor(() => expect(screen.getByText("Early Dec")).toBeInTheDocument());
  });

  it("adding a future season keeps both seasons in the list", async () => {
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

    openAddSeason();
    const addName = await screen.findByLabelText("Name");
    const addDialog = addName.closest("dialog") as HTMLDialogElement;
    const inAddDialog = within(addDialog);
    fireEvent.change(addName, { target: { value: "Early Dec" } });
    fireEvent.change(inAddDialog.getAllByLabelText("Starts")[0]!, {
      target: { value: "2026-12-01" },
    });
    fireEvent.change(inAddDialog.getAllByLabelText("Ends")[0]!, {
      target: { value: "2026-12-31" },
    });
    const starts = inAddDialog.getAllByLabelText("Starts")[1]!;
    const ends = inAddDialog.getAllByLabelText("Ends")[1]!;
    fireEvent.change(starts, { target: { value: "14:30" } });
    fireEvent.change(ends, { target: { value: "17:30" } });
    fireEvent.click(inAddDialog.getAllByRole("button", { name: /Save season/ })[0]!);

    await waitFor(() => expect(screen.getByText("Early Dec")).toBeInTheDocument());

    const section = seasonsSection();
    expect(section.textContent).toContain("Mid-Oct");
    expect(section.textContent).toContain("Early Dec");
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

    openAddSeason();
    const warnName = await screen.findByLabelText("Name");
    const warnDialog = warnName.closest("dialog") as HTMLDialogElement;
    const inWarnDialog = within(warnDialog);
    fireEvent.change(warnName, { target: { value: "Early Dec" } });
    fireEvent.change(inWarnDialog.getAllByLabelText("Starts")[0]!, {
      target: { value: "2026-12-01" },
    });
    fireEvent.change(inWarnDialog.getAllByLabelText("Ends")[0]!, {
      target: { value: "2026-12-31" },
    });
    const starts = inWarnDialog.getAllByLabelText("Starts")[1]!;
    const ends = inWarnDialog.getAllByLabelText("Ends")[1]!;
    fireEvent.change(starts, { target: { value: "14:30" } });
    fireEvent.change(ends, { target: { value: "17:30" } });
    fireEvent.click(inWarnDialog.getAllByRole("button", { name: /Save season/ })[0]!);

    await waitFor(() => expect(mockCreateSeason).toHaveBeenCalled());
    const warningDialog = await screen.findByRole("heading", {
      name: /fall outside/i,
      hidden: true,
    });
    expect(warningDialog).toBeInTheDocument();
    expect(screen.getByText(/Mia/)).toBeInTheDocument();
    expect(screen.getByText(/Egret Park/)).toBeInTheDocument();
  });

  it("deletes a season through the confirm step and removes it from the list", async () => {
    mockDeleteSeason.mockResolvedValue({ ok: true, data: { warnings: [] } });
    mockFetchPreview.mockResolvedValue({ ok: true, data: basePreview });
    renderPage();

    expect(seasonsSection().textContent).toContain("Mid-Oct");
    openEditSeason("Mid-Oct");

    // The Edit modal's quiet "Delete season" link opens the confirm step.
    const editDeletes = await screen.findAllByRole("button", {
      name: "Delete season",
    });
    fireEvent.click(editDeletes[0]!);

    // DeleteSeasonConfirmModal → the final red Delete season button.
    await screen.findByRole("heading", { name: "Delete Mid-Oct?" });
    const confirmButtons = screen.getAllByRole("button", { name: "Delete season" });
    // The last "Delete season" button is the confirm (bg-danger) one.
    const confirm = confirmButtons.find((button) =>
      button.className.includes("bg-danger"),
    );
    expect(confirm).toBeDefined();
    fireEvent.click(confirm!);

    await waitFor(() => expect(mockDeleteSeason).toHaveBeenCalledWith("s-oct"));
    await waitFor(() =>
      expect(seasonsSection().textContent).not.toContain("Mid-Oct"),
    );
    expect(seasonsSection().textContent).toContain("Nov");
  });

  it("previews impact warnings in the confirm step before the delete fires", async () => {
    // Delete-from-modal does a dry-run against GET /seasons/:id/delete-impact
    // and shows the resulting warnings inside the confirm step. The actual
    // DELETE is skipped here; we only care that the warnings land in front
    // of the coach before they confirm.
    mockFetchSeasonDeleteImpact.mockResolvedValueOnce({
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

    openEditSeason("Mid-Oct");
    const editDeletes = await screen.findAllByRole("button", {
      name: "Delete season",
    });
    fireEvent.click(editDeletes[0]!);

    // The dry-run resolves and the confirm step lists each warning inline.
    await screen.findByRole("heading", { name: "Delete Mid-Oct?" });
    await waitFor(() =>
      expect(screen.getByText(/Ava and Max · Egret Park/)).toBeInTheDocument(),
    );
  });
});

describe("CoachAvailabilityContent — edit season", () => {
  it("edit button opens the form prefilled with the season's data", async () => {
    renderPage();
    openEditSeason("Mid-Oct");

    const nameInput = (await screen.findByLabelText("Name")) as HTMLInputElement;
    expect(nameInput.value).toBe("Mid-Oct");

    const dialog = nameInput.closest("dialog") as HTMLDialogElement;
    const inDialog = within(dialog);
    expect(
      (inDialog.getAllByLabelText("Starts")[0]! as HTMLInputElement).value,
    ).toBe("2026-10-15");
    expect(
      inDialog.getByRole("heading", { name: "Edit season" }),
    ).toBeInTheDocument();
    expect(
      inDialog.getAllByRole("button", { name: /Save season/ }).length,
    ).toBeGreaterThan(0);
  });

  it("saving an edited season updates the card in the list", async () => {
    mockPatchSeason.mockResolvedValue({
      ok: true,
      data: {
        season: season({
          id: "s-oct",
          name: "Mid-Oct Revised",
          startDate: "2026-10-15",
          isCurrent: true,
        }),
        warnings: [],
      },
    });
    mockFetchPreview.mockResolvedValue({ ok: true, data: basePreview });
    renderPage();

    openEditSeason("Mid-Oct");
    const nameInput = (await screen.findByLabelText("Name")) as HTMLInputElement;
    const dialog = nameInput.closest("dialog") as HTMLDialogElement;
    const inDialog = within(dialog);

    fireEvent.change(nameInput, { target: { value: "Mid-Oct Revised" } });
    const saveButtons = inDialog.getAllByRole("button", { name: /Save season/ });
    fireEvent.click(saveButtons[0]!);

    await waitFor(() =>
      expect(mockPatchSeason).toHaveBeenCalledWith(
        "s-oct",
        expect.objectContaining({ name: "Mid-Oct Revised" }),
      ),
    );
    await waitFor(() =>
      expect(seasonsSection().textContent).toContain("Mid-Oct Revised"),
    );
  });

  it("shows a validation error in the form when all teaching days are deselected", async () => {
    renderPage();
    openEditSeason("Mid-Oct");

    const nameInput = await screen.findByLabelText("Name");
    const dialog = nameInput.closest("dialog") as HTMLDialogElement;
    const inDialog = within(dialog);

    // Day buttons use full-day aria-labels; the visible glyph is one letter.
    for (const day of [
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ]) {
      fireEvent.click(inDialog.getByRole("button", { name: day }));
    }
    const saveButtons = inDialog.getAllByRole("button", { name: /Save season/ });
    fireEvent.click(saveButtons[0]!);

    expect(
      inDialog.getByText("Pick at least one day you teach this season."),
    ).toBeInTheDocument();
    expect(mockPatchSeason).not.toHaveBeenCalled();
  });

  it("surfaces the impact warning modal when editing a season returns warnings", async () => {
    mockPatchSeason.mockResolvedValue({
      ok: true,
      data: {
        season: season({
          id: "s-oct",
          name: "Mid-Oct",
          startDate: "2026-10-15",
          isCurrent: true,
        }),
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

    openEditSeason("Mid-Oct");
    const nameInput = await screen.findByLabelText("Name");
    const dialog = nameInput.closest("dialog") as HTMLDialogElement;
    const inDialog = within(dialog);
    const saveButtons = inDialog.getAllByRole("button", { name: /Save season/ });
    fireEvent.click(saveButtons[0]!);

    await waitFor(() => expect(mockPatchSeason).toHaveBeenCalled());
    const warningHeading = await screen.findByRole("heading", {
      name: /fall outside/i,
      hidden: true,
    });
    expect(warningHeading).toBeInTheDocument();
    expect(screen.getByText(/Lily/)).toBeInTheDocument();
    expect(screen.getByText(/Sunrise Pool/)).toBeInTheDocument();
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

    fireEvent.click(
      screen.getByRole("button", { name: /Add a day off or custom hours/ }),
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

    fireEvent.click(screen.getByRole("button", { name: "Delete one-off change" }));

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

    fireEvent.click(screen.getByRole("button", { name: "Edit one-off change" }));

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
      name: /fall outside/i,
      hidden: true,
    });
    expect(warningDialog).toBeInTheDocument();
    expect(screen.getByText(/Noah/)).toBeInTheDocument();
    expect(screen.getByText(/Lincoln Pool/)).toBeInTheDocument();
  });
});

describe("CoachAvailabilityContent — layout", () => {
  it("renders every top-level section once, with no pressed tab controls", () => {
    renderPage();
    // No old sub-tab buttons
    expect(
      screen.queryByRole("button", { name: "Seasons", pressed: true }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "One-off changes" }),
    ).not.toBeInTheDocument();
    // Seasons card heading and per-season edit button are present
    expect(screen.getByRole("heading", { name: "Seasons" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Mid-Oct" })).toBeInTheDocument();
    // New headings (replacing One-off changes)
    expect(
      screen.getByRole("heading", { name: "Time off and changes" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "What parents see" }),
    ).toBeInTheDocument();
  });
});

describe("CoachAvailabilityContent — robustness", () => {
  it("renders without crashing when a season has an empty endDate", () => {
    // Guards against stale API responses missing end_date. The season
    // still renders — classified as ended (empty string < today) and
    // reachable via the Past seasons reveal, not the default list.
    renderPage({
      seasons: [season({ endDate: "" as string, name: "Legacy Fall" })],
    });
    expect(
      within(seasonsSection()).queryByText("Legacy Fall"),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Past seasons/ }));
    expect(
      within(seasonsSection()).getByText("Legacy Fall"),
    ).toBeInTheDocument();
  });

  it("marks a season as Current only on days inside its start-to-end range", () => {
    // Regression for the "November to early Dec (Nov 8 to Dec 5)" row
    // showing as Current when today is Dec 28. The server flags isCurrent
    // on startDate only; withIsCurrent in the content layer recomputes.
    renderPage({
      today: "2026-12-28",
      seasons: [
        season({
          id: "nov",
          name: "November to early December",
          startDate: "2026-11-08",
          endDate: "2026-12-05",
          isCurrent: true,
        }),
      ],
      config: baseConfig,
    });
    // The season's status pill reads "Ended", not "Current".
    expect(
      within(seasonsSection()).queryByText("November to early December"),
    ).not.toBeInTheDocument();
    // And it's reachable via Past seasons, pilled as "Ended".
    fireEvent.click(screen.getByRole("button", { name: /Past seasons/ }));
    const row = within(seasonsSection()).getByText(
      "November to early December",
    );
    expect(row).toBeInTheDocument();
    // The matching card contains the Ended pill.
    const card = row.closest("button");
    expect(card).not.toBeNull();
    expect(within(card as HTMLElement).getByText("Ended")).toBeInTheDocument();
  });

  it("hides the Past seasons button when every season is current or upcoming", () => {
    renderPage({
      seasons: [
        season({
          id: "fall",
          name: "Fall",
          startDate: "2026-09-01",
          endDate: "2099-12-31",
        }),
      ],
    });
    expect(
      screen.queryByRole("button", { name: /Past seasons/ }),
    ).not.toBeInTheDocument();
  });

  it("keeps a season Current on its last day", () => {
    // Boundary case: today === endDate. The hero and the card both
    // treat it as still Current, not Ended.
    renderPage({
      today: "2026-10-20",
      seasons: [
        season({
          id: "fall",
          name: "Fall",
          startDate: "2026-09-01",
          endDate: "2026-10-20",
          isCurrent: true,
        }),
      ],
    });
    const card = within(seasonsSection()).getByText("Fall").closest("button");
    expect(card).not.toBeNull();
    expect(within(card as HTMLElement).getByText("Current")).toBeInTheDocument();
  });
});

describe("CoachNav active-state", () => {
  it("marks Availability active on /coach/availability and subpaths", () => {
    expect(isCoachLinkActive("/coach/availability", "/coach/availability")).toBe(true);
    expect(isCoachLinkActive("/coach/availability", "/coach/availability/edit")).toBe(true);
    expect(isCoachLinkActive("/coach/availability", "/coach/schedule")).toBe(false);
  });
});
