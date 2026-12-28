"use client";

import { useState } from "react";
import type { ReactNode } from "react";

import type { BalanceResponse, SwimmerCount } from "@swim-app/shared";
import {
  LENGTHS_ALLOWED_BY_GROUP,
  clampSwimmerCount,
  lessonTypeLabel,
  lessonsCoveredBy,
} from "@swim-app/shared";

import { formatApproxHours } from "@/lib/formatApproxHours";

// Shared hours line + "See what this covers" expandable used by both
// /account/balance's big card and the parent dashboard's compact tile.
// Matches docs/mocks/dashboard/balance-what-this-covers.html: ink-style
// pill radiogroup for group size (same look as /book's mode switch) and
// a list limited to the lengths that are bookable for the selected
// group (LENGTHS_ALLOWED_BY_GROUP). On the dashboard the trigger lives
// to the right of the "See history" row via the inlineTrigger prop.

// Price of the cheapest private lesson (30 min × 1 swimmer). Balances
// below this threshold can't book anything, so we drop the hours line
// for an actionable sentence and hide the expandable.
const MIN_LESSON_PRICE_CENTS = 6_000;

const PRESS_BUTTON_CLASS =
  "transition-[transform,opacity] duration-150 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:transform-none";

// Pill labels read as "1 kid", "2 kids" — distinct from lessonTypeLabel
// ("private" / "2-kid") which is tuned for the hours line.
const GROUP_PILL_LABEL: Record<SwimmerCount, string> = {
  1: "1 kid",
  2: "2 kids",
  3: "3 kids",
  4: "4 kids",
};

interface Props {
  balance: BalanceResponse;
  // Both call sites style the hours line on top of a card chrome of
  // their own. The default is the secondary muted body text used in
  // both /account/balance and the dashboard tile.
  hoursLineClassName?: string;
}

export default function BalanceCoverage({
  balance,
  hoursLineClassName = "font-body text-sm text-text-secondary mt-1",
}: Props) {
  const effectiveGroup: SwimmerCount = balance.effectiveUsualGroupSize;
  const groupLabel = lessonTypeLabel(effectiveGroup);
  const showHoursLine = balance.balanceCents >= MIN_LESSON_PRICE_CENTS;
  // The 1-kid-rate override is already baked into
  // effectiveUsualGroupSize (collapses to 1) and into
  // approximatePrivateHours (server computed at the effective rate),
  // so the hours line reads "≈ N hours of private lessons" naturally.
  // Explain why in the tooltip.
  const tooltip = balance.alwaysChargeOneKidRate
    ? "Your family is charged at the 1-swimmer rate ($120/hr) on every lesson."
    : `Based on a ${effectiveGroup}-swimmer lesson at your family's usual group size.`;

  if (!showHoursLine) {
    return (
      <p className={hoursLineClassName} data-testid="balance-not-enough">
        Not quite enough for a 30-minute lesson
      </p>
    );
  }

  return (
    <>
      <p
        className={hoursLineClassName}
        title={tooltip}
        data-testid="balance-hours-line"
      >
        {formatApproxHours(balance.approximatePrivateHours)} of {groupLabel} lessons
      </p>
      <CoverageToggle
        balanceCents={balance.balanceCents}
        effectiveGroup={effectiveGroup}
        allowFourKidLessons={balance.allowFourKidLessons}
      />
    </>
  );
}

// Stacked trigger (divider above + full-width "See what this covers")
// by default; inline trigger ("What this covers" on the right of a
// caller-provided leftSlot row, panel below with a divider) when
// inlineTrigger is set; standalone pill-shaped card with sparkle icon
// and chevron when slimCard is set (used on /account/balance under the
// hero). Opens to a pill radiogroup for group size and a list of
// (length / lessons) rows filtered by LENGTHS_ALLOWED_BY_GROUP.
export function CoverageToggle({
  balanceCents,
  effectiveGroup,
  allowFourKidLessons,
  inlineTrigger,
  slimCard,
}: {
  balanceCents: number;
  effectiveGroup: SwimmerCount;
  allowFourKidLessons: boolean;
  inlineTrigger?: { leftSlot: ReactNode };
  slimCard?: boolean;
}) {
  // Default to the family's effective group, clamped to what the UI
  // offers (4 only when the flag is on).
  const initial = clampSwimmerCount(
    Math.min(effectiveGroup, allowFourKidLessons ? 4 : 3),
  );
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<SwimmerCount>(initial);

  const availableGroups: SwimmerCount[] = allowFourKidLessons
    ? [1, 2, 3, 4]
    : [1, 2, 3];
  const allowedLengths = LENGTHS_ALLOWED_BY_GROUP[selected];
  // 30 min is only parent-bookable at group 1. "Groups of 3 book
  // 60-minute lessons." covers groups of 3 and 4 (both lists are [60]).
  const footnote =
    selected === 1
      ? null
      : selected === 2
        ? "30-minute lessons are for 1 swimmer."
        : "Groups of 3 book 60-minute lessons.";

  const panel = (
    <div className="mt-2 flex flex-col gap-3" data-testid="coverage-grid-body">
      <div className="flex flex-col gap-2">
        <span className="font-body text-sm text-text-secondary">
          About this many lessons for
        </span>
        <div
          role="radiogroup"
          aria-label="Group size"
          className="flex gap-1 p-1 rounded-full bg-surface-soft"
        >
          {availableGroups.map((count) => {
            const active = count === selected;
            return (
              <button
                key={count}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setSelected(count)}
                data-testid={`coverage-grid-group-pill-${count}`}
                className={
                  active
                    ? `flex-1 min-h-11 rounded-full text-sm font-bold bg-heading text-background focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${PRESS_BUTTON_CLASS}`
                    : `flex-1 min-h-11 rounded-full text-sm font-bold text-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${PRESS_BUTTON_CLASS}`
                }
              >
                {GROUP_PILL_LABEL[count]}
              </button>
            );
          })}
        </div>
      </div>

      <ul className="divide-y divide-border border-t border-border">
        {allowedLengths.map((minutes) => {
          const covered = lessonsCoveredBy(balanceCents, minutes, selected);
          return (
            <li
              key={minutes}
              className="flex items-center justify-between py-3 font-body"
              data-testid={`coverage-grid-cell-${selected}-${minutes}`}
            >
              <span className="text-sm text-text">{minutes} min</span>
              <span className="text-sm font-bold text-heading">
                {covered} {covered === 1 ? "lesson" : "lessons"}
              </span>
            </li>
          );
        })}
      </ul>

      {footnote ? (
        <p
          className="pt-2 border-t border-border font-body text-xs text-text-secondary"
          data-testid="coverage-grid-footnote"
        >
          {footnote}
        </p>
      ) : null}
    </div>
  );

  if (slimCard) {
    return (
      <div className="rounded-card border border-border bg-surface-raised">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          data-testid="coverage-grid-toggle"
          className={`w-full min-h-14 flex items-center justify-between gap-2.5 px-5 rounded-card text-left font-body text-[15px] font-bold text-heading focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${PRESS_BUTTON_CLASS}`}
        >
          <span className="flex items-center gap-2.5">
            <SparkleIcon />
            See what your balance covers
          </span>
          <span className="text-text-secondary">
            <Chevron open={open} />
          </span>
        </button>
        {open ? (
          <div className="border-t border-border px-5 pb-5">{panel}</div>
        ) : null}
      </div>
    );
  }

  if (inlineTrigger) {
    return (
      <>
        <div className="mt-3.5 flex items-center justify-between text-sm font-semibold">
          {inlineTrigger.leftSlot}
          <button
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            aria-expanded={open}
            data-testid="coverage-grid-toggle"
            className={`inline-flex items-center gap-1.5 min-h-11 text-text-secondary hover:text-text transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring rounded-full px-2 -mx-2 ${PRESS_BUTTON_CLASS}`}
          >
            <span>What this covers</span>
            <Chevron open={open} />
          </button>
        </div>
        {open ? (
          <div className="mt-3 border-t border-border pt-3">{panel}</div>
        ) : null}
      </>
    );
  }

  return (
    <div className="mt-4 border-t border-border pt-3">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        data-testid="coverage-grid-toggle"
        className={`w-full min-h-11 flex items-center justify-between gap-2 text-left font-body text-sm text-text-secondary py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring rounded-full ${PRESS_BUTTON_CLASS}`}
      >
        <span>See what this covers</span>
        <Chevron open={open} />
      </button>
      {open ? panel : null}
    </div>
  );
}

function SparkleIcon() {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="currentColor"
      className="shrink-0 text-accent"
    >
      <path d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z" />
    </svg>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-text-secondary transition-transform duration-150 motion-reduce:transition-none"
      style={{ transform: open ? "rotate(180deg)" : "rotate(0deg)" }}
    >
      <polyline points="3.5,5 7,8.5 10.5,5" />
    </svg>
  );
}
