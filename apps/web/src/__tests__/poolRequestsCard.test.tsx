import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CoachPendingHomePool } from "@swim-app/shared";

const { approveSpy, rejectSpy } = vi.hoisted(() => ({
  approveSpy: vi.fn(),
  rejectSpy: vi.fn(),
}));

vi.mock(
  "@/content/CoachDashboardContent/poolRequestsActions",
  () => ({
    approvePoolRequestAction: (...args: unknown[]) => approveSpy(...args),
    rejectPoolRequestAction: (...args: unknown[]) => rejectSpy(...args),
  }),
);

import PoolRequestsCard from "../content/CoachDashboardContent/PoolRequestsCard";

function makeItem(overrides: Partial<CoachPendingHomePool> = {}): CoachPendingHomePool {
  return {
    poolId: "11111111-1111-1111-1111-111111111111",
    poolName: "Backyard pool",
    address: "12 Ridgeview",
    city: "Irvine",
    householdId: "22222222-2222-2222-2222-222222222222",
    householdName: "Quintero household",
    createdAt: "2026-01-01T00:00:00.000Z",
    driveMinutes: 32,
    defaultSharedPoolName: "Swallows Park",
    ...overrides,
  };
}

describe("PoolRequestsCard", () => {
  beforeEach(() => {
    approveSpy.mockReset();
    rejectSpy.mockReset();
  });

  it("renders nothing when there are no pending items", () => {
    const { container } = render(<PoolRequestsCard initialItems={[]} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId("pool-requests-card")).toBeNull();
  });

  it("renders a row with the drive time and the household / pool labels", () => {
    render(<PoolRequestsCard initialItems={[makeItem()]} />);
    expect(screen.getByTestId("pool-requests-card")).toBeInTheDocument();
    expect(screen.getByText("Quintero household")).toBeInTheDocument();
    const poolLink = screen.getByRole("link", { name: "Backyard pool" });
    expect(poolLink).toHaveAttribute(
      "href",
      "/coach/families/22222222-2222-2222-2222-222222222222",
    );
    expect(screen.getByText("12 Ridgeview, Irvine")).toBeInTheDocument();
    expect(screen.getByText("32 min from Swallows Park")).toBeInTheDocument();
  });

  it("falls back to Drive time unavailable when the backend returns null", () => {
    render(
      <PoolRequestsCard
        initialItems={[
          makeItem({ driveMinutes: null, defaultSharedPoolName: null }),
        ]}
      />,
    );
    expect(screen.getByText("Drive time unavailable")).toBeInTheDocument();
  });

  it("renders an inline error when the pending fetch failed", () => {
    render(
      <PoolRequestsCard initialItems={[]} initialResult={{ ok: false }} />,
    );
    expect(screen.getByText(/couldn.t load pool requests/i)).toBeInTheDocument();
  });

  it("approves a pool via the server action and drops the row on success", async () => {
    approveSpy.mockResolvedValueOnce({
      kind: "ok",
      data: {
        id: "pool",
        name: "Backyard pool",
        address: "12 Ridgeview",
        city: "Irvine",
        state: "CA",
        zip: "92618",
        isHomePool: true,
        isActive: true,
        priority: 999,
        isDefaultHomePool: false,
        approvalStatus: "approved" as const,
        approvalReason: null,
        driveTimeFailedAt: null,
      },
    });

    const item = makeItem();
    render(<PoolRequestsCard initialItems={[item]} />);

    await act(async () => {
      fireEvent.click(
        screen.getByTestId(`pool-request-approve-${item.poolId}`),
      );
    });

    expect(approveSpy).toHaveBeenCalledWith(item.householdId, item.poolId);
    await waitFor(() =>
      expect(screen.queryByTestId("pool-requests-card")).toBeNull(),
    );
  });

  it("does not fire approve twice when the button is clicked during the exit window", async () => {
    // Hold the first call open so both clicks land while the first
    // approve is still in-flight — simulating a user double-clicking
    // or a stray second click during the 220ms row exit.
    let resolveApprove: (value: unknown) => void = () => {};
    approveSpy.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveApprove = resolve;
        }),
    );

    const item = makeItem();
    render(<PoolRequestsCard initialItems={[item]} />);
    const button = screen.getByTestId(`pool-request-approve-${item.poolId}`);

    // Two clicks before the server call returns. The in-flight guard
    // should drop the second one.
    await act(async () => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(approveSpy).toHaveBeenCalledTimes(1);

    // Resolve the held promise so the row finishes its exit cleanly.
    await act(async () => {
      resolveApprove({
        kind: "ok",
        data: {
          id: "pool",
          name: "Backyard pool",
          address: "12 Ridgeview",
          city: "Irvine",
          state: "CA",
          zip: "92618",
          isHomePool: true,
          isActive: true,
          priority: 999,
          isDefaultHomePool: false,
          approvalStatus: "approved" as const,
          approvalReason: null,
          driveTimeFailedAt: null,
        },
      });
    });
    await waitFor(() =>
      expect(screen.queryByTestId("pool-requests-card")).toBeNull(),
    );
    // Still only one server call after the row unmounts.
    expect(approveSpy).toHaveBeenCalledTimes(1);
  });

  it("rejects a pool with a note and forwards it to the server action", async () => {
    rejectSpy.mockResolvedValueOnce({
      kind: "ok",
      data: {
        id: "pool",
        name: "Backyard pool",
        address: "12 Ridgeview",
        city: "Irvine",
        state: "CA",
        zip: "92618",
        isHomePool: true,
        isActive: true,
        priority: 999,
        isDefaultHomePool: false,
        approvalStatus: "rejected" as const,
        approvalReason: "Too far from any shared pool",
        driveTimeFailedAt: null,
      },
    });

    const item = makeItem();
    render(<PoolRequestsCard initialItems={[item]} />);

    fireEvent.click(screen.getByTestId(`pool-request-reject-open-${item.poolId}`));
    fireEvent.change(
      screen.getByTestId(`pool-request-reject-reason-${item.poolId}`),
      { target: { value: "Too far from any shared pool" } },
    );

    await act(async () => {
      fireEvent.click(
        screen.getByTestId(`pool-request-reject-confirm-${item.poolId}`),
      );
    });

    expect(rejectSpy).toHaveBeenCalledWith(
      item.householdId,
      item.poolId,
      { reason: "Too far from any shared pool" },
    );
    await waitFor(() =>
      expect(screen.queryByTestId("pool-requests-card")).toBeNull(),
    );
  });

  it("rejects a pool with no note and sends an empty payload", async () => {
    rejectSpy.mockResolvedValueOnce({
      kind: "ok",
      data: {
        id: "pool",
        name: "Backyard pool",
        address: "12 Ridgeview",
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

    const item = makeItem();
    render(<PoolRequestsCard initialItems={[item]} />);

    fireEvent.click(screen.getByTestId(`pool-request-reject-open-${item.poolId}`));
    await act(async () => {
      fireEvent.click(
        screen.getByTestId(`pool-request-reject-confirm-${item.poolId}`),
      );
    });

    expect(rejectSpy).toHaveBeenCalledWith(item.householdId, item.poolId, {});
    await waitFor(() =>
      expect(screen.queryByTestId("pool-requests-card")).toBeNull(),
    );
  });

  it("labels the reject textarea as an optional note to the family", () => {
    const item = makeItem();
    render(<PoolRequestsCard initialItems={[item]} />);
    fireEvent.click(screen.getByTestId(`pool-request-reject-open-${item.poolId}`));
    expect(screen.getByText(/note to the family \(optional\)/i)).toBeInTheDocument();
  });
});
