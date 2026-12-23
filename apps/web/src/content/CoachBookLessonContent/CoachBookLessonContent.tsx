"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type {
  CoachBookingWarnings,
  CoachCreateLessonBody,
  CoachHouseholdSearchResult,
  LessonLocation,
  PoolClosure,
  PoolClosureYearly,
} from "@swim-app/shared";
import { priceForLesson } from "@swim-app/shared";

import Step1HouseholdPicker from "./Step1HouseholdPicker";
import Step2TimePicker from "./Step2TimePicker";
import CoachBookBatchFlow, { type CoachBatchMode } from "./CoachBookBatchFlow";
import Step3Success from "./Step3Success";
import ConfirmBookingDialog, {
  type ConfirmSummary,
} from "./ConfirmBookingDialog";
import {
  fetchFamilyBalanceAction,
  fetchFamilyHomePoolsAction,
  submitCoachBookingAction,
} from "./actions";
import { type BookingStep } from "./helpers";

interface Props {
  initialHousehold: CoachHouseholdSearchResult | null;
  initialSwimmerIds: string[];
  namedPools: LessonLocation[];
  // Coach's current default pool resolved server-side against today's date
  // using resolveDefaultPool. Null when no shared pool survives. Used to
  // preselect in Step 2; the picker re-resolves as the coach navigates.
  defaultLocationId?: string | null;
  // Closures let Step 2 disable pools that are closed on the viewed date
  // and re-resolve the default when the week changes. Default to [].
  oneOffClosures?: PoolClosure[];
  yearlyClosures?: PoolClosureYearly[];
  // Server config value threaded through to the confirmation dialog so the
  // max-advance warning string stays in sync with the real limit.
  bookingMaxAdvanceWeeks: number;
}

interface PendingBooking {
  summary: ConfirmSummary;
  swimmerIds: string[];
  householdId: string;
  locationId: string;
  // When overrideWindow is true the dialog expects the server to compute
  // warnings on first attempt; the client's checkboxes track acknowledgement.
  overrideWindow: boolean;
}

interface SuccessState {
  lessonId: string;
  startsAtUtc: string;
  durationMinutes: 30 | 45 | 60;
  locationName: string;
  householdName: string;
  swimmerFirstNames: string[];
}

type Mode = "single" | CoachBatchMode;

export default function CoachBookLessonContent({
  initialHousehold,
  initialSwimmerIds,
  namedPools,
  defaultLocationId = null,
  oneOffClosures = [],
  yearlyClosures = [],
  bookingMaxAdvanceWeeks,
}: Props) {
  // Pre-fill: when entering from /coach/swimmers/[id], step 1 is skipped
  // and we go directly to step 2 with the household + swimmer selected.
  const [step, setStep] = useState<BookingStep>(
    initialHousehold !== null && initialSwimmerIds.length > 0 ? "pickTime" : "pickHousehold",
  );
  const [household, setHousehold] = useState<CoachHouseholdSearchResult | null>(
    initialHousehold,
  );
  const [swimmerIds, setSwimmerIds] = useState<string[]>(initialSwimmerIds);
  const [pending, setPending] = useState<PendingBooking | null>(null);
  const [serverWarnings, setServerWarnings] = useState<CoachBookingWarnings | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [success, setSuccess] = useState<SuccessState | null>(null);
  // When the family can't cover the lesson, the server returns 422
  // insufficient_balance. The dialog keeps the booking inputs and offers
  // "Book as free lesson" — the coach's escape hatch per ADR 036 Phase 4.
  const [balanceShortfall, setBalanceShortfall] = useState<{
    balanceCents: number;
    priceCents: number;
    shortfallCents: number;
  } | null>(null);
  // Family balance for the chosen household. Null until the fetch
  // resolves OR when the fetch fails — the dialog hides the balance line
  // in that case and relies on the server's 422 fallback.
  const [balanceCents, setBalanceCents] = useState<number | null>(null);
  // ADR 040: family's active home pools. Fetched client-side whenever the
  // selected household changes so the Step 2 picker shows the family's
  // pools alongside shared pools. Reset to [] when the family is cleared.
  const [homePools, setHomePools] = useState<LessonLocation[]>([]);
  // Up-front Charge / Free toggle in the confirm dialog. Defaults to
  // "balance" per ADR 036 Phase 6; the dialog flips to "free" automatically
  // when the family can't cover the lesson.
  const [chargeType, setChargeType] =
    useState<CoachCreateLessonBody["chargeType"]>("balance");

  // Batch booking (Multiple + Weekly). Single mode keeps the existing
  // dialog + success flow untouched; the batch flow component owns its
  // own picks, pattern, review, and submit state.
  const [mode, setMode] = useState<Mode>("single");
  const [batchSuccess, setBatchSuccess] = useState<{
    batchId: string;
    lessonCount: number;
  } | null>(null);

  useEffect(() => {
    if (!household) {
      setBalanceCents(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const result = await fetchFamilyBalanceAction(household.householdId);
      if (cancelled) return;
      setBalanceCents(result ? result.balanceCents : null);
    })();
    return () => {
      cancelled = true;
    };
  }, [household]);

  // Load the selected family's home pools on every household change.
  // When the family is cleared, reset so the previous family's pools
  // don't leak into step 2.
  useEffect(() => {
    if (!household) {
      setHomePools([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const pools = await fetchFamilyHomePoolsAction(household.householdId);
      if (cancelled) return;
      setHomePools(pools);
    })();
    return () => {
      cancelled = true;
    };
  }, [household]);

  function handleSelectHousehold(next: CoachHouseholdSearchResult) {
    setHousehold(next);
    // Reset swimmers if the user switched to a different household.
    if (household?.householdId !== next.householdId) {
      setSwimmerIds([]);
    }
  }

  function handleToggleSwimmer(swimmerId: string) {
    setSwimmerIds((prev) => {
      if (prev.includes(swimmerId)) {
        return prev.filter((id) => id !== swimmerId);
      }
      if (prev.length >= 4) return prev;
      return [...prev, swimmerId];
    });
  }

  function handleContinueToStep2() {
    if (household && swimmerIds.length > 0) {
      setStep("pickTime");
    }
  }

  function handleBackToStep1() {
    setStep("pickHousehold");
  }

  const swimmerFirstNames = useMemo(() => {
    if (!household) return [];
    return swimmerIds
      .map((id) => household.swimmers.find((swimmer) => swimmer.id === id)?.firstName ?? null)
      .filter((name): name is string => name !== null);
  }, [household, swimmerIds]);

  function handleStartConfirm(args: {
    startsAtUtc: string;
    durationMinutes: 30 | 45 | 60;
    locationId: string;
    locationName: string;
    overrideWindow: boolean;
  }) {
    if (!household) return;
    setPending({
      summary: {
        householdName: household.householdName,
        swimmerFirstNames,
        locationName: args.locationName,
        startsAtUtc: args.startsAtUtc,
        durationMinutes: args.durationMinutes,
        overrideWindow: args.overrideWindow,
      },
      swimmerIds,
      householdId: household.householdId,
      locationId: args.locationId,
      overrideWindow: args.overrideWindow,
    });
    setServerWarnings(null);
    setSubmitError(null);
  }

  async function submitBooking(
    acknowledgedWarnings: CoachBookingWarnings,
    chargeTypeOverride?: CoachCreateLessonBody["chargeType"],
  ) {
    if (!pending) return;
    setIsSubmitting(true);
    setSubmitError(null);
    const effectiveChargeType = chargeTypeOverride ?? chargeType;
    const result = await submitCoachBookingAction({
      householdId: pending.householdId,
      swimmerIds: pending.swimmerIds,
      locationId: pending.locationId,
      startsAt: pending.summary.startsAtUtc,
      durationMinutes: pending.summary.durationMinutes,
      overrideWindow: pending.overrideWindow || serverWarnings !== null,
      acknowledgedWarnings,
      chargeType: effectiveChargeType,
    });
    setIsSubmitting(false);

    if (result.kind === "created") {
      setSuccess({
        lessonId: result.lesson.id,
        startsAtUtc: result.lesson.startsAt,
        durationMinutes: result.lesson.durationMinutes,
        locationName: pending.summary.locationName,
        householdName: pending.summary.householdName,
        swimmerFirstNames,
      });
      setPending(null);
      setBalanceShortfall(null);
      setStep("success");
      return;
    }
    if (result.kind === "warnings") {
      // Server surfaced one or more warnings. Keep the dialog open and show
      // the acknowledge list.
      setServerWarnings(result.body.warnings);
      // Flip overrideWindow on so the next submit includes the full ack set.
      setPending((prev) =>
        prev ? { ...prev, overrideWindow: true } : prev,
      );
      return;
    }
    if (result.kind === "slot_unavailable") {
      setSubmitError(
        "That time isn't available anymore. Pick another one.",
      );
      return;
    }
    if (result.kind === "insufficient_balance") {
      // Map by error code so a payment problem never surfaces as "that
      // time isn't available." Coach's escape hatch is "Book as free" —
      // the dialog shows balance/price/shortfall and offers a retry.
      setBalanceShortfall({
        balanceCents: result.balanceCents,
        priceCents: result.priceCents,
        shortfallCents: result.shortfallCents,
      });
      return;
    }
    setSubmitError(result.message);
  }

  function handleBookAsFree() {
    // Family-balance gate failed; rerun the same booking inputs with
    // chargeType='free'. The server writes a free_lesson ledger marker
    // and no charge is made.
    void submitBooking(
      serverWarnings ?? ({
        outsideHours: false,
        maxAdvanceExceeded: false,
        travelBufferViolated: false,
        dailyCapExceeded: false,
        blockedTimeOverlap: false,
      } satisfies CoachBookingWarnings),
      "free",
    );
  }

  function handleCancelConfirm() {
    setPending(null);
    setServerWarnings(null);
    setSubmitError(null);
    setBalanceShortfall(null);
    setChargeType("balance");
  }

  function handleModeChange(next: Mode) {
    setMode(next);
    setBatchSuccess(null);
  }

  // Price the pending lesson in cents so the dialog can show
  // balance + lesson + Charge/Free toggle. Server pricing is
  // authoritative; this is display-only.
  const pendingPriceCents = pending
    ? priceForLesson(
        pending.summary.durationMinutes,
        Math.max(1, Math.min(4, pending.swimmerIds.length)) as 1 | 2 | 3 | 4,
      )
    : null;

  if (success !== null) {
    return <Step3Success {...success} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <Link
          href="/coach/schedule"
          className="text-sm text-link underline hover:text-link-hover"
        >
          ← Schedule
        </Link>
      </div>
      <h1 className="font-heading text-3xl tablet:text-4xl text-heading">
        Book a lesson
      </h1>

      {step === "pickHousehold" && (
        <Step1HouseholdPicker
          initialHouseholds={household ? [household] : []}
          selectedHousehold={household}
          selectedSwimmerIds={swimmerIds}
          onSelectHousehold={handleSelectHousehold}
          onToggleSwimmer={handleToggleSwimmer}
          onContinue={handleContinueToStep2}
        />
      )}

      {step === "pickTime" && household && (
        <div className="flex flex-col gap-4">
          <div
            className="flex items-center gap-1 self-start rounded-md border border-border bg-background p-1"
            role="tablist"
            aria-label="Booking mode"
          >
            {([
              { value: "single" as const, label: "Single" },
              { value: "manual" as const, label: "Multiple dates" },
              { value: "weekly" as const, label: "Weekly" },
            ]).map((option) => {
              const isActive = mode === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleModeChange(option.value)}
                  className={`rounded-md px-3 py-1 text-sm transition-colors duration-150 motion-reduce:transition-none ${
                    isActive
                      ? "bg-heading text-background font-semibold"
                      : "text-text hover:bg-surface-soft"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          {mode === "single" && (
            <Step2TimePicker
              household={household}
              swimmerIds={swimmerIds}
              namedPools={namedPools}
              homePools={homePools}
              defaultLocationId={defaultLocationId}
              oneOffClosures={oneOffClosures}
              yearlyClosures={yearlyClosures}
              onConfirm={handleStartConfirm}
              onBack={handleBackToStep1}
            />
          )}

          {(mode === "manual" || mode === "weekly") && batchSuccess === null && (
            <CoachBookBatchFlow
              mode={mode}
              household={household}
              initialSwimmerIds={swimmerIds}
              namedPools={namedPools}
              homePools={homePools}
              defaultLocationId={defaultLocationId}
              oneOffClosures={oneOffClosures}
              yearlyClosures={yearlyClosures}
              onBack={handleBackToStep1}
              onBooked={(result) => setBatchSuccess(result)}
            />
          )}

          {batchSuccess !== null && (
            <div className="flex flex-col gap-3 rounded-card border border-border bg-surface-soft p-4">
              <p className="font-semibold text-text">
                {batchSuccess.lessonCount}{" "}
                {batchSuccess.lessonCount === 1 ? "lesson" : "lessons"} booked.
              </p>
              <div className="flex flex-wrap gap-2">
                <Link
                  href={`/coach/batches/${batchSuccess.batchId}`}
                  className="min-h-[44px] px-4 inline-flex items-center rounded-button border-2 border-button-outline text-button-outline text-sm font-semibold"
                >
                  View batch
                </Link>
                <button
                  type="button"
                  onClick={() => setBatchSuccess(null)}
                  className="min-h-[44px] px-4 inline-flex items-center rounded-button bg-button-primary-background text-button-primary-text text-sm font-bold"
                >
                  Book more
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {pending !== null && (
        <ConfirmBookingDialog
          open={true}
          summary={pending.summary}
          warnings={serverWarnings}
          balanceShortfall={balanceShortfall}
          balanceCents={balanceCents}
          priceCents={pendingPriceCents}
          chargeType={chargeType}
          onChangeChargeType={setChargeType}
          bookingMaxAdvanceWeeks={bookingMaxAdvanceWeeks}
          isSubmitting={isSubmitting}
          errorMessage={submitError}
          onCancel={handleCancelConfirm}
          onSubmit={(acknowledgedWarnings) => submitBooking(acknowledgedWarnings)}
          onBookAsFree={handleBookAsFree}
        />
      )}
    </div>
  );
}

