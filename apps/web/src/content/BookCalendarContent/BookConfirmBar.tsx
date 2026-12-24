"use client";

import { useEffect, useRef, useState } from "react";

import PendingLabel from "@/components/PendingLabel";
import { formatDollars } from "@/lib/formatDollars";

import {
  formatSlotRangeWithDate,
  formatSwimmerListShort,
} from "./helpers";

interface Swimmer {
  id: string;
  firstName: string;
}

interface Props {
  selectedStartsAt: string | null;
  tooSoon: boolean;
  durationMinutes: 30 | 45 | 60;
  swimmerIds: string[];
  swimmers?: readonly Swimmer[];
  needsApproval: boolean;
  bookingMinAdvanceHours: number | null;
  balanceCents: number | null;
  totalPriceCents: number;
  onConfirm: () => void;
  isConfirming: boolean;
  onAddFunds?: () => void;
}

const TITLE_BASE = "text-[15px] font-bold text-heading";

export default function BookConfirmBar({
  selectedStartsAt,
  tooSoon,
  durationMinutes,
  swimmerIds,
  swimmers,
  needsApproval,
  bookingMinAdvanceHours,
  balanceCents,
  totalPriceCents,
  onConfirm,
  isConfirming,
  onAddFunds,
}: Props) {
  const hasSelection = selectedStartsAt !== null && !tooSoon;
  const hasSwimmers = swimmerIds.length > 0;
  const confirmEnabled = hasSelection && hasSwimmers && !isConfirming;

  const slideIn = useFirstPickSlide(hasSelection);

  const names = resolveFirstNames(swimmerIds, swimmers);
  const namesText = formatSwimmerListShort(names);
  const swimmerLabel =
    namesText.length > 0
      ? namesText
      : hasSwimmers
        ? `${swimmerIds.length} swimmer${swimmerIds.length === 1 ? "" : "s"}`
        : "";

  const title = hasSelection
    ? formatSlotRangeWithDate(selectedStartsAt, durationMinutes).split(" \u00b7 ")
        .slice(0, 2)
        .join(" \u00b7 ")
    : tooSoon
      ? buildTooSoonLabel(bookingMinAdvanceHours)
      : "Pick a time";

  const subtitle = (() => {
    const parts: string[] = [];
    if (swimmerLabel.length > 0) parts.push(swimmerLabel);
    parts.push(`${durationMinutes} min`);
    if (hasSelection && hasSwimmers) {
      parts.push(formatDollars(totalPriceCents));
    } else if (!hasSelection && hasSwimmers) {
      parts.push(formatDollars(totalPriceCents));
    }
    return parts.join(" \u00b7 ");
  })();

  const showBalanceLine = balanceCents !== null && hasSelection && hasSwimmers;
  const isShort = showBalanceLine && totalPriceCents > (balanceCents ?? 0);
  const balanceAfter = showBalanceLine
    ? (balanceCents ?? 0) - totalPriceCents
    : null;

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
              className={TITLE_BASE}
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
                <span className="text-heading font-semibold">
                  {splitSubtitle(subtitle).lead}
                </span>
                {splitSubtitle(subtitle).tail}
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
            {needsApproval && hasSelection && (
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
                ? " bg-button-primary-background text-button-primary-text"
                : " bg-border text-text-secondary cursor-default")
            }
          >
            <PendingLabel
              isPending={isConfirming}
              label="Confirm"
              pendingLabel={"Booking\u2026"}
            />
          </button>
        </div>
      </div>
    </div>
  );
}

// Slide the bar up from offscreen the first time a slot gets picked.
// A session-scoped ref holds the one-shot state. After the first pick,
// subsequent re-renders keep the bar in place.
function useFirstPickSlide(hasSelection: boolean): boolean {
  const triggeredRef = useRef(false);
  const [slideIn, setSlideIn] = useState(false);

  useEffect(() => {
    if (!hasSelection) return;
    if (triggeredRef.current) {
      setSlideIn(true);
      return;
    }
    triggeredRef.current = true;
    // Start off-screen, then animate in on the next frame.
    setSlideIn(false);
    const raf = requestAnimationFrame(() => setSlideIn(true));
    return () => cancelAnimationFrame(raf);
  }, [hasSelection]);

  // When there's no selection yet (fresh page load), keep the bar visible
  // in place so the "Pick a time" guidance line is never offscreen; the
  // slide-up only fires once a real pick happens.
  if (!hasSelection && !triggeredRef.current) return true;
  return slideIn;
}

function resolveFirstNames(
  swimmerIds: string[],
  swimmers: readonly Swimmer[] | undefined,
): string[] {
  if (swimmers === undefined || swimmerIds.length === 0) return [];
  const byId = new Map(swimmers.map((swimmer) => [swimmer.id, swimmer.firstName]));
  return swimmerIds
    .map((id) => byId.get(id))
    .filter((name): name is string => typeof name === "string" && name.length > 0);
}

function buildTooSoonLabel(bookingMinAdvanceHours: number | null): string {
  if (bookingMinAdvanceHours === null) return "Too close to the lesson";
  const unit = bookingMinAdvanceHours === 1 ? "hour" : "hours";
  return `Less than ${bookingMinAdvanceHours} ${unit} away`;
}

// Styling split: the swimmer-name cluster reads prominent (text-heading),
// the duration and price read muted. Builds the subtitle as a two-part
// string so the layout doesn't need separate props.
function splitSubtitle(subtitle: string): { lead: string; tail: string } {
  const separator = " \u00b7 ";
  const idx = subtitle.indexOf(separator);
  if (idx === -1) return { lead: subtitle, tail: "" };
  return { lead: subtitle.slice(0, idx), tail: subtitle.slice(idx) };
}
