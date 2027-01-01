"use client";

import { useEffect, useState, useTransition } from "react";

import SessionErrorText from "@/components/SessionErrorText";
import { formatDollars } from "@/lib/formatDollars";
import { redirectToPolicyUpdated } from "@/lib/policyAcceptanceRedirect";

import { createBookingAction } from "./actions";
import { lessonPriceCents } from "./bookingRules";
import { formatSlotRangeWithDate, formatSwimmerListShort, type BookingState } from "./helpers";
import {
  clearPendingBooking,
  readPendingBookingForFamily,
  RESUME_BOOKING_PATH,
  type PendingBooking,
} from "./InsufficientBalanceModal";

interface BookResumeBannerProps {
  swimmerNames: ReadonlyMap<string, string>;
  poolNames: ReadonlyMap<string, string>;
  alwaysChargeOneKidRate: boolean;
  // True while a payment went through and its credit isn't on the balance yet.
  isCreditPending: boolean;
  onBooked: (state: Extract<BookingState, { status: "success" }>) => void;
  onInsufficient: (
    state: Extract<BookingState, { status: "insufficient_balance" }>,
  ) => void;
}

export default function BookResumeBanner({
  swimmerNames,
  poolNames,
  alwaysChargeOneKidRate,
  isCreditPending,
  onBooked,
  onInsufficient,
}: BookResumeBannerProps) {
  const [pending, setPending] = useState<PendingBooking | null>(null);
  const [submitting, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    // Only run on mount in the browser.
    const params = new URLSearchParams(window.location.search);
    const isResume = params.get("resume") === "1";
    if (!isResume) return;
    const stored = readPendingBookingForFamily(new Set(swimmerNames.keys()));
    // Batch stashes rehydrate via BookCalendarContent's resume effect —
    // the banner only speaks to the "one lesson at a time" flow.
    if (stored && stored.mode === "single") {
      setPending({
        startsAt: stored.startsAt,
        durationMinutes: stored.durationMinutes,
        locationId: stored.locationId,
        swimmerIds: stored.swimmerIds,
      });
    }
    // Reads the address and the saved booking once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!pending) return null;

  const pendingNames = pending.swimmerIds
    .map((id) => swimmerNames.get(id))
    .filter((name) => name !== undefined);
  const details = [
    formatSwimmerListShort(pendingNames),
    poolNames.get(pending.locationId) ?? "",
    formatDollars(
      lessonPriceCents(pending.durationMinutes, pending.swimmerIds.length, alwaysChargeOneKidRate),
    ),
  ]
    .filter((part) => part !== "")
    .join(" \u00b7 ");

  function handleFinish() {
    if (!pending) return;
    setErrorMessage(null);
    const form = new FormData();
    form.append("startsAt", pending.startsAt);
    form.append("durationMinutes", String(pending.durationMinutes));
    form.append("locationId", pending.locationId);
    for (const id of pending.swimmerIds) form.append("swimmerIds", id);
    startTransition(async () => {
      const next = await createBookingAction({ status: "idle" }, form);
      if (next.status === "success") {
        clearPendingBooking();
        onBooked(next);
        return;
      }
      if (next.status === "insufficient_balance") {
        onInsufficient(next);
        return;
      }
      if (next.status === "policy_acceptance_required") {
        redirectToPolicyUpdated(RESUME_BOOKING_PATH);
        return;
      }
      if (next.status === "error") {
        setErrorMessage(next.message);
        return;
      }
      // "idle" shouldn't come back from a submit, but handle it so the
      // exhaustive-switch TypeScript check stays satisfied.
      setErrorMessage("Something went wrong. Please try again.");
    });
  }

  function handleDismiss() {
    clearPendingBooking();
    setPending(null);
  }

  return (
    <div
      role="region"
      aria-label="Finish booking"
      className="rounded-card border border-divider-section bg-card text-text-on-section p-4 tablet:p-5 mb-4"
    >
      <p className="font-body text-sm font-semibold uppercase tracking-wide text-text-secondary-on-section">
        Finish your booking
      </p>
      <p className="font-body text-base font-bold mt-2 tabular-nums">
        {formatSlotRangeWithDate(pending.startsAt, pending.durationMinutes)}
      </p>
      <p className="font-body text-base mt-1 tabular-nums">{details}</p>
      <div className="mt-4 flex flex-col tablet:flex-row gap-2">
        <button
          type="button"
          onClick={handleFinish}
          disabled={submitting || isCreditPending}
          className="min-h-[52px] rounded-full bg-accent-on-section text-on-accent font-body font-bold text-base px-6 cursor-pointer transition-opacity duration-150 motion-reduce:transition-none hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {submitting ? "Booking…" : isCreditPending ? "Waiting for your credit" : "Book"}
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          className="min-h-[44px] font-body text-sm text-text-secondary-on-section hover:text-text-on-section cursor-pointer transition-colors duration-150 motion-reduce:transition-none"
        >
          Not now
        </button>
      </div>
      {errorMessage ? (
        // Red doesn't show up on the navy card, so the message gets a page-colored box.
        <p
          role="alert"
          className="font-body text-sm text-danger bg-background rounded-card px-4 py-2 mt-3"
        >
          <SessionErrorText message={errorMessage} returnPath={RESUME_BOOKING_PATH} />
        </p>
      ) : null}
    </div>
  );
}
