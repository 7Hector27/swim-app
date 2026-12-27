import { formatUnsignedDollars } from "@/components/BalanceHistory";
import SwimmerFormHero from "@/components/SwimmerFormHero";

interface Props {
  balanceCents: number | null;
}

export default function HistoryHero({ balanceCents }: Props) {
  const rightSlot =
    balanceCents !== null ? (
      <div>
        <div className="text-xs font-extrabold tracking-[0.08em] text-accent-on-section">
          CURRENT BALANCE
        </div>
        <div className="font-heading text-4xl leading-tight tabular-nums">
          {formatUnsignedDollars(balanceCents)}
        </div>
      </div>
    ) : (
      <div className="text-sm text-text-secondary-on-section">
        Balance unavailable
      </div>
    );

  return (
    <SwimmerFormHero
      backHref="/account/balance"
      backLabel="Balance"
      narrow
      title="Transaction history"
      subtitle="Every charge, refund and adjustment on your balance."
      rightSlot={rightSlot}
      tile={
        <div
          aria-hidden="true"
          className="flex-shrink-0 flex items-center justify-center w-16 h-16 rounded-[18px] bg-card text-accent-on-section"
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
