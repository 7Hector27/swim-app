"use client";

import PendingLabel from "@/components/PendingLabel";
import { formatDollars } from "@/lib/formatDollars";

interface Props {
  // Line 1 under the eyebrow — "Timmy and Lily · 45 min".
  heading: string;
  // Line 2 under the heading — "Carbajal Home Pool" (single) or an
  // additional qualifier for multi / recurring. Empty string hides it.
  subheading: string;
  // Grey box content: Fraunces date on top, muted time range below.
  // When blockLabel is empty, the block collapses to the pre-pick
  // placeholder ("Pick a time", disabled Confirm).
  blockLabel: string;
  blockDetail: string;
  buttonLabel: string;
  needsApproval: boolean;
  hasAnyPick: boolean;
  balanceCents: number | null;
  totalPriceCents: number;
  canConfirm: boolean;
  isConfirming: boolean;
  onConfirm: () => void;
  onAddFunds?: () => void;
}

export default function BookSummaryCard({
  heading,
  subheading,
  blockLabel,
  blockDetail,
  buttonLabel,
  needsApproval,
  hasAnyPick,
  balanceCents,
  totalPriceCents,
  canConfirm,
  isConfirming,
  onConfirm,
  onAddFunds,
}: Props) {
  const confirmEnabled = canConfirm && !isConfirming;
  const showBalanceLine = balanceCents !== null && hasAnyPick;
  const balanceAfter = showBalanceLine ? (balanceCents ?? 0) - totalPriceCents : null;
  const isShort = showBalanceLine && totalPriceCents > (balanceCents ?? 0);

  return (
    <aside
      aria-label="Booking summary"
      className="hidden desktop:block desktop:sticky desktop:top-6 rounded-card border border-border bg-surface-raised p-5"
      data-testid="book-summary-card"
    >
      <p className="text-xs font-bold tracking-[0.08em] uppercase text-text-secondary">
        Your lesson
      </p>
      <p className="mt-3 text-base font-bold text-heading">{heading}</p>
      {subheading.length > 0 && (
        <p className="text-sm text-text-secondary">{subheading}</p>
      )}

      <div className="mt-3.5 p-3.5 rounded-[14px] bg-surface-soft">
        {blockLabel.length > 0 ? (
          <>
            <p
              className="font-heading text-[20px] text-heading"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {blockLabel}
            </p>
            {blockDetail.length > 0 && (
              <p
                className="mt-0.5 text-[15px] text-text"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {blockDetail}
              </p>
            )}
          </>
        ) : (
          <>
            <p className="font-heading text-[20px] text-text-secondary">
              {blockDetail.length > 0 ? blockDetail : "Pick a time"}
            </p>
          </>
        )}
      </div>

      <div className="my-4 flex flex-col gap-2">
        <div className="flex items-baseline justify-between text-[15px]">
          <span className="text-text-secondary">Price</span>
          <b className="text-heading" style={{ fontVariantNumeric: "tabular-nums" }}>
            {formatDollars(totalPriceCents)}
          </b>
        </div>
        {showBalanceLine && (
          <div className="flex items-baseline justify-between text-sm text-text-secondary">
            <span>Balance after</span>
            <span style={{ fontVariantNumeric: "tabular-nums" }}>
              {formatDollars(balanceCents ?? 0)} &rarr;{" "}
              <span className={isShort ? "font-semibold text-danger" : ""}>
                {formatDollars(balanceAfter ?? 0)}
              </span>
            </span>
          </div>
        )}
        {isShort && onAddFunds !== undefined && (
          <button
            type="button"
            onClick={onAddFunds}
            data-testid="summary-add-funds"
            className="self-start text-xs font-bold text-link underline"
          >
            Add funds
          </button>
        )}
        {needsApproval && hasAnyPick && (
          <p className="text-xs text-text-secondary">Jason will confirm this one.</p>
        )}
      </div>

      <button
        type="button"
        onClick={onConfirm}
        disabled={!confirmEnabled}
        data-testid="confirm-single-desktop"
        className={
          "w-full h-[52px] rounded-button text-base font-bold" +
          " transition-[background-color,color,transform] duration-[160ms]" +
          " [transition-timing-function:var(--ease-out)]" +
          " motion-reduce:transition-none active:scale-[0.97] motion-reduce:transform-none" +
          (confirmEnabled
            ? " bg-button-primary-background text-button-primary-text cursor-pointer hover:opacity-90"
            : " bg-border text-text-secondary cursor-not-allowed")
        }
      >
        <PendingLabel
          isPending={isConfirming}
          label={buttonLabel}
          pendingLabel={"Booking\u2026"}
        />
      </button>
    </aside>
  );
}
