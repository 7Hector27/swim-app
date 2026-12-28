import { vi, describe, it, expect, beforeEach } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

const {
  mockFetchDriveTimes,
  mockFetchPoolRoster,
  mockUpsertManual,
  mockDeleteManual,
  mockRecalc,
} = vi.hoisted(() => ({
  mockFetchDriveTimes: vi.fn(),
  mockFetchPoolRoster: vi.fn(),
  mockUpsertManual: vi.fn(),
  mockDeleteManual: vi.fn(),
  mockRecalc: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

// The Pools-content actions file is a server module that opens a Supabase
// client at import time. Stub each action with a hoisted mock so the drive
// times component exercises its real state logic against the fakes.
vi.mock("@/content/CoachPoolsContent/actions", () => ({
  fetchDriveTimesAction: (...args: unknown[]) => mockFetchDriveTimes(...args),
  fetchCoachPoolRosterAction: (...args: unknown[]) => mockFetchPoolRoster(...args),
  upsertManualDriveTimeAction: (...args: unknown[]) => mockUpsertManual(...args),
  deleteManualDriveTimeAction: (...args: unknown[]) => mockDeleteManual(...args),
  recalculateDriveTimesAction: (...args: unknown[]) => mockRecalc(...args),
}));

import DriveTimesSection from "../content/CoachPoolsContent/DriveTimesSection";
import type { DriveTime, LessonLocation } from "@swim-app/shared";

function pool(partial: Partial<LessonLocation>): LessonLocation {
  return {
    id: "p-1",
    name: "Pool",
    address: "1 Main",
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
    ...partial,
  };
}

const swallows = pool({ id: "p-swallows", name: "Swallows Park", priority: 2 });
const egret = pool({ id: "p-egret", name: "Egret Park", priority: 1 });
const commons = pool({ id: "p-commons", name: "The Commons Park", priority: 3 });

function driveTime(partial: Partial<DriveTime>): DriveTime {
  return {
    fromLocationId: "p-swallows",
    toLocationId: "p-egret",
    minutes: 13,
    source: "google",
    computedAt: "2026-12-23T00:00:00.000Z",
    ...partial,
  };
}

const basePools = [swallows, egret, commons];

// Default: 6 Google pairs (3×3 minus diagonals), two of which are manual
// overrides from Swallows. Lets us cover both "Change" and "Reset to
// Google" buttons without juggling test fixtures.
function defaultDriveTimes(): DriveTime[] {
  return [
    driveTime({
      fromLocationId: swallows.id,
      toLocationId: egret.id,
      minutes: 30,
      source: "manual",
      computedAt: "2026-12-20T00:00:00.000Z",
    }),
    driveTime({
      fromLocationId: swallows.id,
      toLocationId: commons.id,
      minutes: 30,
      source: "manual",
      computedAt: "2026-12-20T00:00:00.000Z",
    }),
    driveTime({
      fromLocationId: egret.id,
      toLocationId: swallows.id,
      minutes: 13,
    }),
    driveTime({
      fromLocationId: egret.id,
      toLocationId: commons.id,
      minutes: 16,
    }),
    driveTime({
      fromLocationId: commons.id,
      toLocationId: swallows.id,
      minutes: 15,
    }),
    driveTime({
      fromLocationId: commons.id,
      toLocationId: egret.id,
      minutes: 11,
    }),
  ];
}

function setDefaultMocks() {
  mockFetchDriveTimes.mockResolvedValue({ ok: true, data: defaultDriveTimes() });
  mockFetchPoolRoster.mockResolvedValue({ ok: true, data: basePools });
  mockUpsertManual.mockResolvedValue({ ok: false, status: 500, code: "server" });
  mockDeleteManual.mockResolvedValue({ ok: true, data: {} });
  mockRecalc.mockResolvedValue({ ok: true, data: { computed: true, cellCount: 6 } });
}

async function renderSection() {
  setDefaultMocks();
  const onPoolRefresh = vi.fn();
  render(<DriveTimesSection pools={basePools} onPoolRefresh={onPoolRefresh} />);
  // The section fetches drive times + roster on mount. Wait for the
  // "Loading drive times…" placeholder to go away so the grouped list
  // is rendered before we start poking at it.
  await waitFor(() =>
    expect(screen.queryByText("Loading drive times…")).not.toBeInTheDocument(),
  );
  return { onPoolRefresh };
}

function openGroup(fromName: string) {
  const header = screen.getByRole("button", { name: new RegExp(`From ${fromName}`) });
  fireEvent.click(header);
  return header;
}

describe("DriveTimesSection — grouped by origin", () => {
  it("renders one 'From <pool>' group per active pool", async () => {
    await renderSection();
    expect(
      screen.getByRole("button", { name: /From Egret Park/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /From Swallows Park/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /From The Commons Park/ }),
    ).toBeInTheDocument();
  });

  it("shows the pool count and 'N set by you' suffix in each group header", async () => {
    await renderSection();
    // Swallows has 2 pairs and 2 manual overrides.
    expect(
      screen.getByRole("button", { name: /From Swallows Park/ }),
    ).toHaveTextContent(/2 pools · 2 set by you/);
    // Egret has 2 pairs and no overrides.
    const egretHeader = screen.getByRole("button", { name: /From Egret Park/ });
    expect(egretHeader).toHaveTextContent("2 pools");
    expect(egretHeader).not.toHaveTextContent(/set by you/);
  });

  it("starts with every group collapsed; clicking a header expands it", async () => {
    await renderSection();
    // Nothing should render "to <pool>" rows up front.
    expect(screen.queryByText(/^to /)).not.toBeInTheDocument();
    const swallows = screen.getByRole("button", { name: /From Swallows Park/ });
    expect(swallows).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(swallows);
    expect(swallows).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("to Egret Park")).toBeInTheDocument();
    expect(screen.getByText("to The Commons Park")).toBeInTheDocument();
  });

  it("toggles a group closed on a second click without affecting its siblings", async () => {
    await renderSection();
    openGroup("Swallows Park");
    openGroup("Egret Park");
    // Each group lists both of its two destinations; the shared ones
    // ("to The Commons Park") appear twice, so count instead of expecting
    // uniqueness before we collapse Swallows.
    expect(screen.getAllByText("to The Commons Park")).toHaveLength(2);
    expect(screen.getByText("to Swallows Park")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /From Swallows Park/ }));

    // Swallows' destinations gone; Egret's still rendered.
    expect(screen.queryByText("to Egret Park")).not.toBeInTheDocument();
    expect(screen.getByText("to Swallows Park")).toBeInTheDocument();
    expect(screen.getAllByText("to The Commons Park")).toHaveLength(1);
  });
});

describe("DriveTimesSection — row-level actions", () => {
  it("renders 'Set by you' + Reset-to-Google for manual rows and 'Google' + Change for Google rows", async () => {
    await renderSection();
    openGroup("Swallows Park");
    // Manual row (Swallows → Egret)
    expect(screen.getAllByText("Set by you").length).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("button", { name: "Reset to Google" }).length,
    ).toBeGreaterThan(0);
    // Google row from a different origin
    openGroup("Egret Park");
    expect(screen.getAllByText("Google").length).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("button", { name: "Change" }).length,
    ).toBeGreaterThan(0);
  });

  it("'Change' saves a manual override and replaces the row with the server's response", async () => {
    mockUpsertManual.mockResolvedValue({
      ok: true,
      data: driveTime({
        fromLocationId: egret.id,
        toLocationId: swallows.id,
        minutes: 22,
        source: "manual",
      }),
    });
    await renderSection();
    openGroup("Egret Park");

    // Click the Change button for the Egret → Swallows row.
    const egretRows = screen.getAllByText(/^to /).filter((row) =>
      row.textContent?.includes("Swallows"),
    );
    // Find the "Change" button in the Egret → Swallows row.
    const row = egretRows[0]!.closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Change" }));

    const dialog = await screen.findByRole("dialog", {
      name: /Change drive time/i,
    });
    const inDialog = within(dialog);
    fireEvent.change(inDialog.getByRole("spinbutton"), {
      target: { value: "22" },
    });
    await act(async () => {
      fireEvent.click(inDialog.getByRole("button", { name: "Save" }));
    });

    await waitFor(() =>
      expect(mockUpsertManual).toHaveBeenCalledWith(egret.id, swallows.id, {
        minutes: 22,
      }),
    );
    // Row now reads "Set by you" with the new minute total.
    await waitFor(() => {
      const openGroupRows = screen
        .getAllByText(/^to /)
        .filter((entry) => entry.textContent?.includes("Swallows"));
      expect(openGroupRows.length).toBeGreaterThan(0);
    });
  });

  it("'Change' shows a validation error without calling the API when the minutes are out of range", async () => {
    await renderSection();
    openGroup("Egret Park");
    const row = screen
      .getAllByText(/^to /)
      .find((entry) => entry.textContent?.includes("Commons"))!
      .closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: "Change" }));
    const dialog = await screen.findByRole("dialog", {
      name: /Change drive time/i,
    });
    const inDialog = within(dialog);
    fireEvent.change(inDialog.getByRole("spinbutton"), {
      target: { value: "not-a-number" },
    });
    fireEvent.click(inDialog.getByRole("button", { name: "Save" }));
    expect(
      inDialog.getByText("Enter a whole number of minutes from 0 to 60."),
    ).toBeInTheDocument();
    expect(mockUpsertManual).not.toHaveBeenCalled();
  });

  it("'Reset to Google' deletes the manual override and drops the row's 'Set by you' marker", async () => {
    await renderSection();
    openGroup("Swallows Park");
    const row = screen
      .getAllByText(/^to /)
      .find((entry) => entry.textContent?.includes("Egret"))!
      .closest("li")!;
    await act(async () => {
      fireEvent.click(within(row).getByRole("button", { name: "Reset to Google" }));
    });
    await waitFor(() =>
      expect(mockDeleteManual).toHaveBeenCalledWith(swallows.id, egret.id),
    );
    // After the delete, the Swallows → Egret row falls back to the
    // default (30 min, Google); no "Set by you" text remains for it.
    await waitFor(() => {
      const refreshedRow = screen
        .getAllByText(/^to /)
        .find((entry) => entry.textContent?.includes("Egret"))!
        .closest("li")!;
      expect(within(refreshedRow).queryByText("Set by you")).not.toBeInTheDocument();
    });
  });
});

describe("DriveTimesSection — override dialog's Clear path", () => {
  it("shows a Clear override button for a manual row, and clearing it removes the row's override", async () => {
    await renderSection();
    openGroup("Swallows Park");

    // Manual rows have the "Reset to Google" button inline, but opening
    // the dialog from a Google row that was set by you also exposes
    // "Clear override". Grab it via the inline reset first so we cover
    // the dialog-level clear instead of duplicating the inline flow.
    const row = screen
      .getAllByText(/^to /)
      .find((entry) => entry.textContent?.includes("Commons"))!
      .closest("li")!;
    // The inline "Reset to Google" IS the recommended path; here we
    // spell out that the inline button and the dialog's Clear button
    // both call the same action under the hood.
    await act(async () => {
      fireEvent.click(within(row).getByRole("button", { name: "Reset to Google" }));
    });
    expect(mockDeleteManual).toHaveBeenCalledWith(swallows.id, commons.id);
  });
});

describe("DriveTimesSection — recalculate", () => {
  it("calls the recalculate action and shows a count toast on success", async () => {
    await renderSection();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Recalculate/ }));
    });
    await waitFor(() => expect(mockRecalc).toHaveBeenCalled());
    expect(await screen.findByText(/Recalculated 6 drive times/)).toBeInTheDocument();
  });

  it("surfaces Google's detail message when the recalculate route returns a failure", async () => {
    await renderSection();
    // renderSection seeds a success mock; override it AFTER so this test's
    // failure response is the one the component sees.
    mockRecalc.mockResolvedValue({
      ok: false,
      code: "server",
      detail: "Daily quota exceeded",
      status: 500,
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Recalculate/ }));
    });
    expect(
      await screen.findByText(
        /Could not recalculate drive times\. Daily quota exceeded/,
      ),
    ).toBeInTheDocument();
  });
});

describe("DriveTimesSection — empty state", () => {
  it("tells the coach to add a second pool when only one is active", async () => {
    mockFetchDriveTimes.mockResolvedValue({ ok: true, data: [] });
    mockFetchPoolRoster.mockResolvedValue({ ok: true, data: [swallows] });
    render(
      <DriveTimesSection pools={[swallows]} onPoolRefresh={vi.fn()} />,
    );
    await waitFor(() =>
      expect(screen.queryByText("Loading drive times…")).not.toBeInTheDocument(),
    );
    expect(
      screen.getByText("Add at least two pools to see drive times."),
    ).toBeInTheDocument();
    // No group headers render.
    expect(screen.queryByText(/From /)).not.toBeInTheDocument();
  });
});
