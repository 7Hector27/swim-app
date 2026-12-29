import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";

import type {
  BalanceHistoryResponse,
  BalanceResponse,
  CoachFamilyHomePool,
} from "@swim-app/shared";

// jsdom doesn't implement HTMLDialogElement methods; the blocked-lessons
// modal lives inside a native <dialog>, so stub them at module load.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.open = false;
  });
}

// docs/plans/pool-delete.md — coach-side delete UI lives inside
// CoachFamilyDetailContent. Mocks cover the home-pool actions the
// section drives so we can exercise the confirm dialog + 409 blocked
// dialog from the test.
const { mockDeleteHomePool } = vi.hoisted(() => ({
  mockDeleteHomePool: vi.fn(),
}));

vi.mock("../content/CoachFamilyDetailContent/actions", () => ({
  deleteCoachFamilyHomePoolAction: (...args: unknown[]) =>
    mockDeleteHomePool(...args),
  createCoachFamilyHomePoolAction: vi.fn(),
  patchCoachFamilyHomePoolAction: vi.fn(),
  approveParentHomePoolAction: vi.fn(),
  rejectParentHomePoolAction: vi.fn(),
  fetchCashOutPreviewAction: vi.fn(),
  executeCashOutAction: vi.fn(),
  markCashRefundHandledAction: vi.fn(),
  refreshFamilyBalanceAction: vi.fn(),
  fetchMoreFamilyHistoryAction: vi.fn(),
  submitCoachAdjustmentAction: vi.fn(),
}));

import CoachFamilyDetailContent from "../content/CoachFamilyDetailContent/CoachFamilyDetailContent";

const HOUSEHOLD_ID = "11111111-1111-1111-1111-111111111111";
const POOL_ID = "22222222-2222-2222-2222-222222222222";
const LESSON_ID = "33333333-3333-3333-3333-333333333333";

const BASE_BALANCE: BalanceResponse = {
  balanceCents: 10_000,
  approximatePrivateHours: 0.5,
  effectiveUsualGroupSize: 1,
  alwaysChargeOneKidRate: false,
  allowFourKidLessons: false,
};
const BASE_HISTORY: BalanceHistoryResponse = { entries: [], nextCursor: null };

function pool(overrides: Partial<CoachFamilyHomePool> = {}): CoachFamilyHomePool {
  return {
    id: POOL_ID,
    name: "Smith Family Pool",
    address: "100 Sunset Dr",
    city: "Irvine",
    state: "CA",
    zip: "92618",
    isHomePool: true,
    isActive: true,
    priority: 999,
    isDefaultHomePool: false,
    approvalStatus: "approved",
    approvalReason: null,
    driveTimeFailedAt: null,
    driveMinutes: null,
    defaultSharedPoolName: null,
    ...overrides,
  };
}

function renderDetail(pools: CoachFamilyHomePool[]) {
  return render(
    <CoachFamilyDetailContent
      householdId={HOUSEHOLD_ID}
      householdName="Smith household"
      memberFullNames={["Jane Smith"]}
      activeSwimmerCount={1}
      swimmers={{ ok: true, data: [] }}
      initialBalance={BASE_BALANCE}
      initialHistory={BASE_HISTORY}
      initialNeedsManualJobs={[]}
      initialHomePools={{ ok: true, data: pools }}
    />,
  );
}

beforeEach(() => {
  mockDeleteHomePool.mockReset();
});

describe("CoachFamilyDetailContent — home pool delete", () => {
  it("opens the confirm dialog with the pool name and email notice", () => {
    renderDetail([pool()]);
    fireEvent.click(screen.getByTestId("family-home-pools-delete"));
    const modal = screen.getByTestId("family-home-pool-delete-modal");
    expect(modal).toHaveTextContent("Delete Smith Family Pool?");
    expect(modal).toHaveTextContent("The family will get an email.");
  });

  it("drops the pool from the list on success", async () => {
    mockDeleteHomePool.mockResolvedValueOnce({ kind: "ok" });
    renderDetail([pool()]);
    fireEvent.click(screen.getByTestId("family-home-pools-delete"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("family-home-pool-delete-confirm"));
    });
    await waitFor(() => {
      expect(mockDeleteHomePool).toHaveBeenCalledWith(HOUSEHOLD_ID, POOL_ID);
    });
    // The row plays a 200ms exit transition before unmounting; wait it out.
    await waitFor(() =>
      expect(screen.queryByTestId("family-home-pool-row")).toBeNull(),
    );
    await waitFor(() =>
      expect(screen.queryByTestId("family-home-pool-delete-modal")).toBeNull(),
    );
  });

  it("shows the blocked-lessons dialog on 409", async () => {
    mockDeleteHomePool.mockResolvedValueOnce({
      kind: "blocked",
      blocked: {
        error: "home_pool_hide_blocked",
        lessons: [
          {
            lessonId: LESSON_ID,
            startsAt: "2099-04-10T15:00:00.000Z",
            swimmerFirstNames: ["Alex"],
          },
        ],
      },
    });
    renderDetail([pool()]);
    fireEvent.click(screen.getByTestId("family-home-pools-delete"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("family-home-pool-delete-confirm"));
    });
    await waitFor(() => {
      expect(screen.getByText(/Can't delete this pool yet/)).toBeInTheDocument();
    });
    expect(screen.getByText("Alex")).toBeInTheDocument();
    // Row stays put until the coach reschedules.
    expect(screen.getByTestId("family-home-pool-row")).toBeInTheDocument();
  });

  it("surfaces an inline error on an unexpected failure", async () => {
    mockDeleteHomePool.mockResolvedValueOnce({
      kind: "error",
      message: "Could not delete the pool. Please try again.",
    });
    renderDetail([pool()]);
    fireEvent.click(screen.getByTestId("family-home-pools-delete"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("family-home-pool-delete-confirm"));
    });
    await waitFor(() => {
      expect(
        screen.getByText(/Could not delete the pool\. Please try again\./),
      ).toBeInTheDocument();
    });
    expect(screen.getByTestId("family-home-pool-row")).toBeInTheDocument();
  });

  it("does not render a Hide button for home pools", () => {
    renderDetail([pool()]);
    expect(screen.queryByTestId("family-home-pools-hide")).toBeNull();
  });

  it("renders the drive time from the coach's default shared pool for each row", () => {
    renderDetail([
      pool({ driveMinutes: 23, defaultSharedPoolName: "Swallows Park" }),
    ]);
    expect(screen.getByTestId("family-home-pool-drive-time")).toHaveTextContent(
      "23 min from Swallows Park",
    );
  });

  it("falls back to Drive time unavailable when the backend returns null", () => {
    renderDetail([pool()]);
    expect(screen.getByTestId("family-home-pool-drive-time")).toHaveTextContent(
      "Drive time unavailable",
    );
  });

  it("labels the reject note as optional and allows submitting without one", async () => {
    const { mockReject } = await import(
      "../content/CoachFamilyDetailContent/actions"
    ).then((actions) => ({
      mockReject: actions.rejectParentHomePoolAction as unknown as ReturnType<
        typeof vi.fn
      >,
    }));
    mockReject.mockResolvedValueOnce({
      kind: "ok",
      data: {
        id: POOL_ID,
        name: "Smith Family Pool",
        address: "100 Sunset Dr",
        city: "Irvine",
        state: "CA",
        zip: "92618",
        isHomePool: true,
        isActive: true,
        priority: 999,
        isDefaultHomePool: false,
        approvalStatus: "rejected" as const,
        approvalReason: null,
        driveTimeFailedAt: null,
      },
    });
    renderDetail([pool({ approvalStatus: "pending" })]);
    fireEvent.click(screen.getByTestId("family-home-pool-reject"));
    expect(
      screen.getByText(/note to the family \(optional\)/i),
    ).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByTestId("family-home-pool-decision-confirm"));
    });
    expect(mockReject).toHaveBeenCalledWith(HOUSEHOLD_ID, POOL_ID, {});
  });
});

describe("CoachFamilyDetailContent — default pool checkbox", () => {
  const OTHER_POOL_ID = "44444444-4444-4444-4444-444444444444";

  function openEditWithDefault(
    defaultStatus: CoachFamilyHomePool["approvalStatus"],
    editedStatus: CoachFamilyHomePool["approvalStatus"],
  ) {
    renderDetail([
      pool({ name: "Current default", isDefaultHomePool: true, approvalStatus: defaultStatus }),
      pool({ id: OTHER_POOL_ID, name: "Other pool", approvalStatus: editedStatus }),
    ]);
    const row = screen
      .getAllByTestId("family-home-pool-row")
      .find((candidate) => candidate.textContent?.includes("Other pool"));
    fireEvent.click(within(row!).getByTestId("family-home-pools-edit"));
    return screen.getByRole("checkbox", { name: /Use as default/ });
  }

  it.each(["pending", "rejected"] as const)(
    "is off for a %s pool while the family has an approved default",
    (editedStatus) => {
      expect(openEditWithDefault("approved", editedStatus)).toBeDisabled();
      expect(screen.getByText(/Approve this pool first\./)).toBeInTheDocument();
    },
  );

  it.each([
    ["approved", "approved"],
    ["pending", "pending"],
  ] as const)("works when the default is %s and the edited pool is %s", (defaultStatus, editedStatus) => {
    expect(openEditWithDefault(defaultStatus, editedStatus)).toBeEnabled();
  });
});
