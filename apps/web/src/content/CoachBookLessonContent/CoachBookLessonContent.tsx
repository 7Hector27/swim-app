"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type {
  CoachHouseholdSearchResult,
  LessonLocation,
  PoolClosure,
  PoolClosureYearly,
} from "@swim-app/shared";

import CoachPageHeader from "@/components/CoachPageHeader";
import DoneStep from "./DoneStep";
import StepProgress from "./StepProgress";
import WhenStep from "./WhenStep";
import WhoStep from "./WhoStep";
import { fetchFamilyDetailsAction, fetchFamilyHomePoolsAction } from "./actions";
import {
  MAX_SWIMMERS,
  pickedSwimmers,
  swimmerFullName,
  type BookedResult,
  type BookingStep,
  type FamilyDetails,
} from "./helpers";

interface Props {
  initialHousehold: CoachHouseholdSearchResult | null;
  initialSwimmerIds: string[];
  namedPools: LessonLocation[];
  oneOffClosures?: PoolClosure[];
  yearlyClosures?: PoolClosureYearly[];
  bookingMaxAdvanceWeeks: number;
  // LA date, YYYY-MM-DD. Set on the server so both renders agree.
  today: string;
}

// Stable references for the closure defaults.
const NO_CLOSURES: PoolClosure[] = [];
const NO_YEARLY_CLOSURES: PoolClosureYearly[] = [];

export default function CoachBookLessonContent({
  initialHousehold,
  initialSwimmerIds,
  namedPools,
  oneOffClosures = NO_CLOSURES,
  yearlyClosures = NO_YEARLY_CLOSURES,
  bookingMaxAdvanceWeeks,
  today,
}: Props) {
  // Arriving with a family and swimmer (from a swimmer's page) skips Who.
  const [step, setStep] = useState<BookingStep>(
    initialHousehold !== null && initialSwimmerIds.length > 0 ? "when" : "who",
  );
  const [household, setHousehold] = useState(initialHousehold);
  const [swimmerIds, setSwimmerIds] = useState(initialSwimmerIds);
  const [familyDetails, setFamilyDetails] = useState<Record<string, FamilyDetails>>({});
  const [homePools, setHomePools] = useState<{ householdId: string; pools: LessonLocation[] } | null>(
    null,
  );
  const [booked, setBooked] = useState<BookedResult | null>(null);
  // Counts finished bookings. Part of the When step's key, so "Book another"
  // starts with a clean step.
  const [bookingRound, setBookingRound] = useState(0);
  const [hasReachedWhen, setHasReachedWhen] = useState(step === "when");

  const householdId = household?.householdId ?? null;
  const balanceCents =
    householdId === null ? null : (familyDetails[householdId]?.balanceCents ?? null);
  const alwaysChargeOneKidRate =
    householdId !== null && (familyDetails[householdId]?.alwaysChargeOneKidRate ?? false);

  const loadFamilyDetails = useCallback(async (householdIds: string[]) => {
    if (householdIds.length === 0) return;
    const loaded = await fetchFamilyDetailsAction(householdIds).catch(() => ({}));
    setFamilyDetails((previous) => ({ ...previous, ...loaded }));
  }, []);

  // Fresh balance for the family being booked, again after each booking.
  useEffect(() => {
    if (householdId !== null) void loadFamilyDetails([householdId]);
  }, [householdId, bookingRound, loadFamilyDetails]);

  useEffect(() => {
    if (householdId === null) return;
    let cancelled = false;
    void (async () => {
      const pools = await fetchFamilyHomePoolsAction(householdId).catch(() => []);
      if (!cancelled) setHomePools({ householdId, pools });
    })();
    return () => {
      cancelled = true;
    };
  }, [householdId]);

  // On a step change, start at the top with focus on the new heading.
  const previousStepRef = useRef(step);
  useEffect(() => {
    if (previousStepRef.current === step) return;
    previousStepRef.current = step;
    window.scrollTo({ top: 0 });
    document.getElementById(`${step}-heading`)?.focus({ preventScroll: true });
  }, [step]);

  function goToWhen() {
    setHasReachedWhen(true);
    setStep("when");
  }

  function handleSelectHousehold(
    nextHousehold: CoachHouseholdSearchResult,
    matchedId: string | null,
  ) {
    if (nextHousehold.householdId === householdId) return;
    setHousehold(nextHousehold);
    setSwimmerIds(matchedId === null ? [] : [matchedId]);
  }

  function handleToggleSwimmer(swimmerId: string) {
    setSwimmerIds((previous) => {
      if (previous.includes(swimmerId)) return previous.filter((id) => id !== swimmerId);
      return previous.length >= MAX_SWIMMERS ? previous : [...previous, swimmerId];
    });
  }

  function handleBalanceChange(nextBalanceCents: number) {
    if (householdId === null) return;
    setFamilyDetails((previous) => ({
      ...previous,
      [householdId]: {
        ownerFullName: previous[householdId]?.ownerFullName ?? null,
        balanceCents: nextBalanceCents,
        alwaysChargeOneKidRate: previous[householdId]?.alwaysChargeOneKidRate ?? false,
      },
    }));
  }

  function handleBooked(result: BookedResult) {
    if (balanceCents !== null) handleBalanceChange(balanceCents - result.chargedCents);
    setBooked(result);
    setBookingRound((round) => round + 1);
    setStep("done");
  }

  return (
    <div className="flex flex-1 flex-col bg-background">
      <div className="relative">
        {/* Sits in the header's top padding, right above the title. */}
        <div className="absolute inset-x-0 top-1 z-10 tablet:top-3">
          <div className="mx-auto max-w-content px-page">
            <Link
              href="/coach/schedule"
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-accent-on-section transition-colors duration-150 hover:text-text-on-section"
            >
              <BackIcon />
              Schedule
            </Link>
          </div>
        </div>
        <div className="bg-section pt-5 text-text-on-section tablet:pt-3">
          <CoachPageHeader title="Book a lesson" meta={<StepProgress step={step} />} />
        </div>
      </div>

      <main
        id="main-content"
        className="relative mx-auto -mt-14 w-full max-w-content flex-1 px-page pb-tab-safe tablet:-mt-20 tablet:pb-20 desktop:-mt-[110px]"
      >
        <div className="pb-8 tablet:pb-0">
          {step === "who" && (
            <WhoStep
              selectedHousehold={household}
              selectedSwimmerIds={swimmerIds}
              familyDetails={familyDetails}
              onResults={loadFamilyDetails}
              onSelectHousehold={handleSelectHousehold}
              onToggleSwimmer={handleToggleSwimmer}
              onContinue={goToWhen}
            />
          )}
          {hasReachedWhen && step !== "done" && household !== null && (
            <WhenStep
              key={`${household.householdId}-${bookingRound}`}
              isHidden={step !== "when"}
              household={household}
              swimmerIds={swimmerIds}
              namedPools={namedPools}
              homePools={homePools?.householdId === household.householdId ? homePools.pools : null}
              oneOffClosures={oneOffClosures}
              yearlyClosures={yearlyClosures}
              bookingMaxAdvanceWeeks={bookingMaxAdvanceWeeks}
              today={today}
              balanceCents={balanceCents}
              alwaysChargeOneKidRate={alwaysChargeOneKidRate}
              onBalanceChange={handleBalanceChange}
              onChangeWho={() => setStep("who")}
              onBooked={handleBooked}
            />
          )}
          {step === "done" && booked !== null && household !== null && (
            <DoneStep
              booked={booked}
              householdName={household.householdName}
              swimmerNames={pickedSwimmers(household, swimmerIds).map(swimmerFullName)}
              newBalanceCents={balanceCents}
              onBookAnother={goToWhen}
            />
          )}
        </div>
      </main>
    </div>
  );
}

function BackIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}
