"use client";

import SwimmerFormHero from "@/components/SwimmerFormHero";

import type { BalanceResponse } from "@swim-app/shared";

import { formatBalanceCoverage } from "@/lib/formatBalanceCoverage";
import { formatDollars } from "@/lib/formatDollars";
import { useCountUp } from "./useCountUp";

interface Props {
  balance: BalanceResponse | null;
}

export default function BalanceHero({ balance }: Props) {
  const targetCents = balance?.balanceCents ?? 0;
  const animatedCents = useCountUp(targetCents, 900);

  const rightSlot = balance === null ? (
    <p className="text-sm text-text-secondary-on-section">Balance unavailable</p>
  ) : (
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
      <p
        className="mt-0.5 text-sm text-text-secondary-on-section"
        data-testid="balance-coverage-line"
      >
        {formatBalanceCoverage(balance.balanceCents, balance.approximatePrivateHours)}
      </p>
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
