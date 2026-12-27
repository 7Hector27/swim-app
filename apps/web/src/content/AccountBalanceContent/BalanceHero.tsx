"use client";

import SwimmerFormHero from "@/components/SwimmerFormHero";

import type { BalanceResponse } from "@swim-app/shared";
import { lessonTypeLabel } from "@swim-app/shared";

import { formatApproxHours } from "@/lib/formatApproxHours";
import { formatDollars } from "@/lib/formatDollars";
import { useCountUp } from "./useCountUp";

// Shared threshold: below one 30-minute private lesson ($60) the hours
// line reads "Not quite enough for a 30-minute lesson" instead of a
// zero-rounded approximation. Matches the shared BalanceCoverage logic.
const MIN_LESSON_PRICE_CENTS = 6_000;

interface Props {
  balance: BalanceResponse | null;
}

export default function BalanceHero({ balance }: Props) {
  const targetCents = balance?.balanceCents ?? 0;
  const animatedCents = useCountUp(targetCents, 900);
  const effectiveGroup = balance?.effectiveUsualGroupSize ?? 1;
  const groupLabel = lessonTypeLabel(effectiveGroup);
  const hasCoverage =
    balance !== null && balance.balanceCents >= MIN_LESSON_PRICE_CENTS;
  const belowThreshold =
    balance !== null && balance.balanceCents < MIN_LESSON_PRICE_CENTS;
  const tooltip = balance?.alwaysChargeOneKidRate
    ? "Your family is charged at the 1-swimmer rate ($120/hr) on every lesson."
    : `Based on a ${effectiveGroup}-swimmer lesson at your family's usual group size.`;

  const rightSlot = (
    <div>
      <div className="text-xs font-extrabold tracking-[0.08em] text-accent-on-section">
        CURRENT BALANCE
      </div>
      <div
        className="font-heading text-[40px] tablet:text-[48px] leading-[1.05] tabular-nums"
        style={{ letterSpacing: "0.01em" }}
      >
        {formatDollars(animatedCents)}
      </div>
      {hasCoverage ? (
        <p
          className="mt-0.5 text-sm text-text-secondary-on-section"
          title={tooltip}
          data-testid="balance-hours-line"
        >
          {formatApproxHours(balance.approximatePrivateHours)} of {groupLabel} lessons
        </p>
      ) : belowThreshold ? (
        <p
          className="mt-0.5 text-sm text-text-secondary-on-section"
          data-testid="balance-not-enough"
        >
          Not quite enough for a 30-minute lesson
        </p>
      ) : null}
    </div>
  );

  return (
    <SwimmerFormHero
      backHref="/account"
      backLabel="Account"
      narrow
      title="Balance"
      subtitle="Prepaid lesson credit. It never expires."
      rightSlot={rightSlot}
      tile={
        <div
          aria-hidden="true"
          className="flex-shrink-0 flex items-center justify-center w-[52px] h-[52px] tablet:w-16 tablet:h-16 rounded-[18px] bg-card text-accent-on-section"
        >
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="6" width="18" height="14" rx="3" />
            <path d="M3 10h18" />
            <circle cx="16.5" cy="15" r="1.2" fill="currentColor" stroke="none" />
          </svg>
        </div>
      }
    />
  );
}
