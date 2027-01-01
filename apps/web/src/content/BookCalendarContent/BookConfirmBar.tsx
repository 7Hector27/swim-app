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
  // How many lessons this books, so the wording matches.
  lessonCount: number;
  // Why this group can't be booked online. Replaces the balance line.
  blockedReason: string | null;
  // True once the parent has made at least one pick — drives the slide-up
  // on first pick and the balance line visibility.
  hasAnyPick: boolean;
  balanceCents: number | null;
  totalPriceCents: number;
  canConfirm: boolean;
  isConfirming: boolean;
  onConfirm: () => void;
}

export default function BookConfirmBar({
  title,
  subtitle,
  buttonLabel,
  needsApproval,
  lessonCount,
  blockedReason,
  hasAnyPick,
  balanceCents,
  totalPriceCents,
  canConfirm,
  isConfirming,
  onConfirm,
}: Props) {
  const slideIn = useFirstPickSlide(hasAnyPick);
  const showBalanceLine = balanceCents !== null && hasAnyPick && blockedReason === null;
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
        "desktop:hidden sticky bottom-[calc(var(--tab-bar-height)_+_env(safe-area-inset-bottom,_0px))] tablet:bottom-0 z-10" +
        " -mx-[var(--page-padding)]" +
        " transition-transform duration-[200ms] [transition-timing-function:var(--ease-out)] motion-reduce:transition-none" +
        (slideIn ? " translate-y-0" : " translate-y-full")
      }
    >
      <div className="bg-surface-raised border-t border-border px-page py-3 tablet:pb-[calc(0.75rem_+_env(safe-area-inset-bottom,0px))]">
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
            {blockedReason !== null && (
              <p className="text-xs font-semibold text-danger mt-0.5" data-testid="confirm-bar-blocked">
                {blockedReason}
              </p>
            )}
            {showBalanceLine && (
              <p
                className="text-xs text-text-secondary mt-0.5"
                data-testid="confirm-bar-balance"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {isShort ? (
                  <span className="font-semibold text-danger">
                    Add {formatDollars(totalPriceCents - (balanceCents ?? 0))} to book {lessonCount === 1 ? "this lesson" : "these lessons"}
                  </span>
                ) : (
                  <>
                    Balance {formatDollars(balanceCents ?? 0)},{" "}
                    <span>{formatDollars(balanceAfter ?? 0)} after</span>
                  </>
                )}
              </p>
            )}
            {needsApproval && hasAnyPick && blockedReason === null && (
              <p className="text-xs text-text-secondary mt-0.5">
                {lessonCount === 1 ? "Jason will confirm this one." : "Jason will confirm each one."}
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
