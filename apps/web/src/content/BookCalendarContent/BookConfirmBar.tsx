"use client";

import { useEffect, useRef, useState } from "react";

import PendingLabel from "@/components/PendingLabel";
import { formatDollars } from "@/lib/formatDollars";

interface Props {
  // Display strings assembled by the caller — the bar only lays them out.
  // Single: "Fri, Dec 25 · 4:30 to 5:15 PM" / "Pick a time"
  // Multi:  "3 lessons · Dec 25, 29, 30" / "Pick dates"
  // Recurring: "Tuesdays · 4:30 PM · 3 lessons"
  title: string;
  subtitle: string;
  buttonLabel: string;
  needsApproval: boolean;
  // True once the parent has made at least one pick — drives the slide-up
  // on first pick and the balance line visibility.
  hasAnyPick: boolean;
  balanceCents: number | null;
  totalPriceCents: number;
  canConfirm: boolean;
  isConfirming: boolean;
  onConfirm: () => void;
  onAddFunds?: () => void;
}

export default function BookConfirmBar({
  title,
  subtitle,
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
  const slideIn = useFirstPickSlide(hasAnyPick);
  const showBalanceLine = balanceCents !== null && hasAnyPick;
  const isShort = showBalanceLine && totalPriceCents > (balanceCents ?? 0);
  const balanceAfter = showBalanceLine
    ? (balanceCents ?? 0) - totalPriceCents
    : null;
  const confirmEnabled = canConfirm && !isConfirming;

  return (
    <div
      role="region"
      aria-label="Booking selection"
      className={
        "desktop:hidden sticky bottom-0 z-10" +
        " -mx-[var(--page-padding)]" +
        " transition-transform duration-[200ms] [transition-timing-function:var(--ease-out)] motion-reduce:transition-none" +
        (slideIn ? " translate-y-0" : " translate-y-full")
      }
    >
      <div className="bg-surface-raised border-t border-border px-page py-3 pb-[calc(0.75rem_+_env(safe-area-inset-bottom,0px))]">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p
              className="text-[15px] font-bold text-heading"
              data-testid="confirm-bar-title"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {title}
            </p>
            {subtitle.length > 0 && (
              <p
                className="text-xs text-text-secondary mt-0.5"
                data-testid="confirm-bar-subtitle"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {subtitle}
              </p>
            )}
            {showBalanceLine && (
              <p
                className="text-xs text-text-secondary mt-0.5"
                data-testid="confirm-bar-balance"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                Balance {formatDollars(balanceCents ?? 0)},{" "}
                {isShort ? (
                  <span className="font-semibold text-danger">
                    short by {formatDollars(totalPriceCents - (balanceCents ?? 0))}
                  </span>
                ) : (
                  <span>{formatDollars(balanceAfter ?? 0)} after</span>
                )}
                {isShort && onAddFunds !== undefined && (
                  <>
                    {" \u00b7 "}
                    <button
                      type="button"
                      onClick={onAddFunds}
                      data-testid="confirm-bar-add-funds"
                      className="underline font-semibold text-link"
                    >
                      Add funds
                    </button>
                  </>
                )}
              </p>
            )}
            {needsApproval && hasAnyPick && (
              <p className="text-xs text-text-secondary mt-0.5">
                Jason will confirm this one.
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onConfirm}
            disabled={!confirmEnabled}
            data-testid="confirm-single"
            className={
              "flex-none h-[52px] px-[22px] rounded-button text-base font-bold" +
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
        </div>
      </div>
    </div>
  );
}

// Slide the bar up from offscreen the first time a pick lands. A session-
// scoped ref holds the one-shot state; subsequent re-renders keep the bar
// in place. When there's no pick yet (fresh page load), the bar sits in
// place too so the "Pick a time" guidance isn't offscreen.
function useFirstPickSlide(hasAnyPick: boolean): boolean {
  const triggeredRef = useRef(false);
  const [slideIn, setSlideIn] = useState(false);

  useEffect(() => {
    if (!hasAnyPick) return;
    if (triggeredRef.current) {
      setSlideIn(true);
      return;
    }
    triggeredRef.current = true;
    setSlideIn(false);
    const raf = requestAnimationFrame(() => setSlideIn(true));
    return () => cancelAnimationFrame(raf);
  }, [hasAnyPick]);

  if (!hasAnyPick && !triggeredRef.current) return true;
  return slideIn;
}
