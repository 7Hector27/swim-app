// PoolsCard's default-pool toggle (apps/web/src/content/CoachAvailabilityContent/PoolsCard.tsx).
//
// The toggle is optimistic: click flips the radio, then setDefaultPoolAction
// runs on a startTransition. On failure we revert to the previous
// locations state and surface an inline error. This file pins the revert
// branch — without it, a transient 5xx would leave the UI claiming a
// different pool is the default while the DB still reflects the old one.

import { vi, describe, expect, it, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { LessonLocation } from "@swim-app/shared";

const { mockSetDefaultPoolAction } = vi.hoisted(() => ({
  mockSetDefaultPoolAction: vi.fn(),
}));

vi.mock("../content/CoachAvailabilityContent/actions", () => ({
  setDefaultPoolAction: mockSetDefaultPoolAction,
}));

import PoolsCard from "../content/CoachAvailabilityContent/PoolsCard";

const POOL_A: LessonLocation = {
  id: "loc-a",
  name: "Swallows Park",
  address: "1",
  city: "Irvine",
  state: "CA",
  zip: "92602",
  isHomePool: false,
  isActive: true,
  isDefault: true,
  sortOrder: 0,
};

const POOL_B: LessonLocation = {
  id: "loc-b",
  name: "Egret Park",
  address: "2",
  city: "Irvine",
  state: "CA",
  zip: "92602",
  isHomePool: false,
  isActive: true,
  isDefault: false,
  sortOrder: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
});

function renderCard() {
  return render(
    <PoolsCard
      initialLocations={[POOL_A, POOL_B]}
      closures={[]}
      todayIso="2026-12-16"
      onAddClosure={() => {}}
      onEditClosure={() => {}}
      onDeleteClosure={() => {}}
    />,
  );
}

describe("PoolsCard — default-pool toggle", () => {
  it("reverts the optimistic selection and surfaces an inline error when setDefaultPoolAction fails", async () => {
    mockSetDefaultPoolAction.mockResolvedValue({
      ok: false,
      reason: "server",
    });

    renderCard();

    const swallows = screen.getByRole("button", { name: /Swallows Park/ });
    const egret = screen.getByRole("button", { name: /Egret Park/ });

    // Starting state: Swallows is the default (aria-pressed=true), Egret
    // is not (aria-pressed=false).
    expect(swallows.getAttribute("aria-pressed")).toBe("true");
    expect(egret.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(egret);

    // After the failed server action settles the optimistic flip must
    // be undone — Swallows is back as the default — and the inline
    // error renders so Jason knows to retry.
    await waitFor(() => {
      expect(
        screen.getByText("Couldn't update the default pool. Try again."),
      ).toBeInTheDocument();
    });
    expect(swallows.getAttribute("aria-pressed")).toBe("true");
    expect(egret.getAttribute("aria-pressed")).toBe("false");
    expect(mockSetDefaultPoolAction).toHaveBeenCalledWith("loc-b");
  });

  it("keeps the new selection and shows no error when setDefaultPoolAction succeeds", async () => {
    mockSetDefaultPoolAction.mockResolvedValue({
      ok: true,
      data: { ...POOL_B, isDefault: true },
    });

    renderCard();

    const egret = screen.getByRole("button", { name: /Egret Park/ });
    fireEvent.click(egret);

    await waitFor(() => {
      expect(egret.getAttribute("aria-pressed")).toBe("true");
    });
    expect(
      screen.queryByText("Couldn't update the default pool. Try again."),
    ).not.toBeInTheDocument();
  });
});
