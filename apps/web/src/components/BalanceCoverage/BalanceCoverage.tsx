"use client";

import { useState } from "react";

import type { BalanceResponse, SwimmerCount } from "@swim-app/shared";
import {
  LESSON_DURATION_MINUTES_ORDERED,
  clampSwimmerCount,
  lessonTypeLabel,
  lessonsCoveredBy,
} from "@swim-app/shared";

// Shared hours line + "See what this covers" expandable used by both
// /account/balance's big card and the parent dashboard's compact tile.
// Matches the approved mock at docs/mocks/pricing/
// balance-card-see-what-this-covers.png: thin divider above the toggle,
// sentence case + chevron on the toggle, a label + native select when
// open, and a plain list of (duration / N lessons) rows separated by
// thin dividers. No pill radiogroup, no tiles, no footnote, no "Coach-
// booked only" note.

// Price of the cheapest private lesson (30 min × 1 swimmer). Balances
// below this threshold can't book anything, so we drop the hours line
// for an actionable sentence and hide the expandable.
const MIN_LESSON_PRICE_CENTS = 6_000;

const PRESS_BUTTON_CLASS =
  "transition-[transform,opacity] duration-150 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:transform-none";

// Plural wording for the select options and the "N lesson(s)" cells.
// Separate from lessonTypeLabel (which produces "private" / "2-kid" /
// etc. for the hours line) because the select reads as "1 kid", "2 kids".
const GROUP_SELECT_LABEL: Record<SwimmerCount, string> = {
  1: "1 kid",
  2: "2 kids",
  3: "3 kids",
  4: "4 kids",
};

function formatApproxHours(hours: number): string {
  if (hours === 0) return "≈ 0 hours";
  const str = hours % 1 === 0 ? hours.toString() : hours.toFixed(1);
  const noun = hours === 1 ? "hour" : "hours";
  return `≈ ${str} ${noun}`;
}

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

// Thin divider above a toggle row; on open, a label + native select
// and a simple list of 60 / 45 / 30 min rows.
function CoverageToggle({
  balanceCents,
  effectiveGroup,
  allowFourKidLessons,
}: {
  balanceCents: number;
  effectiveGroup: SwimmerCount;
  allowFourKidLessons: boolean;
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

  return (
    <div className="mt-4 border-t border-border pt-3">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        data-testid="coverage-grid-toggle"
        className={`w-full flex items-center justify-between gap-2 text-left font-body text-sm text-text-secondary py-1 ${PRESS_BUTTON_CLASS}`}
      >
        <span>See what this covers</span>
        <Chevron open={open} />
      </button>

      {open ? (
        <div className="mt-2 flex flex-col gap-3" data-testid="coverage-grid-body">
          <div className="flex items-center justify-between gap-3">
            <span className="font-body text-sm text-text-secondary">
              About this many lessons for
            </span>
            <label className="sr-only" htmlFor="coverage-group-select">
              Group size
            </label>
            <select
              id="coverage-group-select"
              value={String(selected)}
              onChange={(event) =>
                setSelected(Number(event.target.value) as SwimmerCount)
              }
              data-testid="coverage-grid-group-select"
              className="min-h-[36px] rounded-md border border-border bg-background text-text font-body text-sm font-semibold px-3 pr-8 cursor-pointer"
            >
              {availableGroups.map((count) => (
                <option key={count} value={String(count)}>
                  {GROUP_SELECT_LABEL[count]}
                </option>
              ))}
            </select>
          </div>

          <ul className="divide-y divide-border">
            {LESSON_DURATION_MINUTES_ORDERED.map((minutes) => {
              const covered = lessonsCoveredBy(balanceCents, minutes, selected);
              return (
                <li
                  key={minutes}
                  className="flex items-center justify-between py-3 font-body"
                  data-testid={`coverage-grid-cell-${selected}-${minutes}`}
                >
                  <span className="text-sm text-text">{minutes} min</span>
                  <span className="text-sm font-semibold text-text">
                    {covered} {covered === 1 ? "lesson" : "lessons"}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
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
