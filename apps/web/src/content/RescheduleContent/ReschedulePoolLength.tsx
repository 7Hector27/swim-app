"use client";

import { useId } from "react";

import type { LessonLocation, SwimmerCount } from "@swim-app/shared";
import { LENGTHS_ALLOWED_BY_GROUP } from "@swim-app/shared";

import { handleRadioGroupKeyDown } from "@/content/BookCalendarContent/radioGroupKeys";
import { formatDollars } from "@/lib/formatDollars";

import { chargeForLength } from "./priceHelpers";

// Pool & length disclosure card. Mocks:
// docs/mocks/lessons/reschedule/reschedule-change-open.html.
//
// Collapsed: pin tile + eyebrow + "<pool name> · <N min>" + "Change" cue.
// Open: card gets a 2px accent border; the trigger flips to "Done" with
// an up chevron; a panel with a pool radio-group, a length radio-group
// (SegmentedControl-shaped so each option shows the price under the
// label), and a soft note slides in with a top divider.
//
// Only lengths valid for the current parent group size are offered
// (ADR 043). Four-kid lessons only expose 60 min so the price list and
// the UI stay consistent with the booking rules.

interface Props {
  pools: LessonLocation[];
  selectedPoolId: string;
  selectedPoolName: string;
  onSelectPool: (id: string) => void;
  durationMinutes: 30 | 45 | 60;
  onSelectLength: (minutes: 30 | 45 | 60) => void;
  swimmerCount: SwimmerCount;
  // What this lesson costs now. Null when it is free.
  currentCharge: { cents: number; durationMinutes: number } | null;
  isOpen: boolean;
  onToggle: () => void;
}

function poolSubLabel(pool: LessonLocation): string {
  // Mock shows an address line. For home pools with a street address,
  // use street + city. For shared pools the string is the whole display.
  const street = pool.address?.trim() ?? "";
  const city = pool.city?.trim() ?? "";
  if (street && city) return `${street}, ${city}`;
  if (street) return street;
  if (city) return city;
  return pool.isHomePool ? "Home pool" : "Shared pool";
}

export default function ReschedulePoolLength({
  pools,
  selectedPoolId,
  selectedPoolName,
  onSelectPool,
  durationMinutes,
  onSelectLength,
  swimmerCount,
  currentCharge,
  isOpen,
  onToggle,
}: Props) {
  const panelId = useId();
  const triggerId = useId();
  const allowedLengths = LENGTHS_ALLOWED_BY_GROUP[swimmerCount];

  return (
    <div
      className={`rounded-card bg-surface-raised text-text overflow-hidden transition-colors duration-150 motion-reduce:transition-none ${
        isOpen ? "border-2 border-accent" : "border border-border"
      }`}
    >
      <div
        className={`flex items-center gap-3 ${isOpen ? "px-[18px] py-[12px]" : "px-5 py-3.5"}`}
      >
        <span
          aria-hidden="true"
          className="flex-none w-10 h-10 rounded-[12px] bg-pill-manager-background text-pill-manager-text flex items-center justify-center"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" />
            <circle cx="12" cy="10" r="2.5" />
          </svg>
        </span>
        <div className="flex-1 min-w-0">
          <h2 className="font-body text-xs font-extrabold tracking-[0.08em] text-text-secondary">
            POOL &amp; LENGTH
          </h2>
          <div className="text-base font-bold text-heading truncate">
            {selectedPoolName} &middot; {durationMinutes} min
          </div>
        </div>
        <button
          id={triggerId}
          type="button"
          aria-expanded={isOpen}
          aria-controls={panelId}
          onClick={onToggle}
          data-testid="reschedule-change-toggle"
          className="flex-none min-h-11 inline-flex items-center gap-1 px-1 text-[15px] font-bold text-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring rounded-md"
        >
          {isOpen ? "Done" : "Change"}
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`transition-transform duration-150 motion-reduce:transition-none ${isOpen ? "rotate-180" : ""}`}
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </div>

      {isOpen && (
        <div
          id={panelId}
          role="region"
          aria-labelledby={triggerId}
          className="px-5 pb-5 pt-4 border-t border-border flex flex-col gap-4"
        >
          <PoolRadioGroup
            pools={pools}
            selectedPoolId={selectedPoolId}
            onSelect={onSelectPool}
          />

          <LengthRadioGroup
            value={durationMinutes}
            onSelect={onSelectLength}
            currentCharge={currentCharge}
            allowedLengths={allowedLengths}
          />

          <p className="text-[13px] leading-snug text-text-secondary bg-surface-soft rounded-[12px] px-3 py-2.5">
            Changing the pool or length updates the open times below.
            {currentCharge !== null && " A different length changes the price."}
          </p>
        </div>
      )}
    </div>
  );
}

function PoolRadioGroup({
  pools,
  selectedPoolId,
  onSelect,
}: {
  pools: LessonLocation[];
  selectedPoolId: string;
  onSelect: (id: string) => void;
}) {
  const groupName = useId();
  return (
    <fieldset className="m-0 p-0 border-0 flex flex-col gap-2">
      <legend className="text-sm font-bold text-heading mb-1 px-0">
        Pool
      </legend>
      {pools.map((pool) => {
        const isChecked = pool.id === selectedPoolId;
        return (
          <label
            key={pool.id}
            className={`relative flex items-center gap-3 px-3.5 py-3 rounded-[14px] cursor-pointer transition-colors duration-150 motion-reduce:transition-none ${
              isChecked
                ? "border-2 border-accent bg-pill-manager-background"
                : "border border-border bg-surface-raised text-text hover:bg-surface-soft"
            } has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus-ring has-[:focus-visible]:outline-offset-2`}
          >
            <input
              type="radio"
              name={groupName}
              value={pool.id}
              checked={isChecked}
              onChange={() => onSelect(pool.id)}
              className="sr-only"
              data-testid={`reschedule-pool-radio-${pool.id}`}
            />
            <span
              aria-hidden="true"
              className={`flex-none w-[22px] h-[22px] rounded-full flex items-center justify-center ${
                isChecked
                  ? "bg-accent text-text-on-section"
                  : "border-2 border-border bg-surface-raised"
              }`}
            >
              {isChecked && (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              )}
            </span>
            <div className="min-w-0">
              <div className="text-[15px] font-bold text-heading truncate">
                {pool.name}
              </div>
              <div className="text-[13px] text-text-secondary truncate">
                {poolSubLabel(pool)}
              </div>
            </div>
          </label>
        );
      })}
    </fieldset>
  );
}

function LengthRadioGroup({
  value,
  onSelect,
  currentCharge,
  allowedLengths,
}: {
  value: 30 | 45 | 60;
  onSelect: (minutes: 30 | 45 | 60) => void;
  currentCharge: Props["currentCharge"];
  allowedLengths: ReadonlyArray<30 | 45 | 60>;
}) {
  return (
    <fieldset className="m-0 p-0 border-0 flex flex-col gap-2">
      <legend className="text-sm font-bold text-heading mb-1 px-0">
        Length
      </legend>
      <div
        role="radiogroup"
        aria-label="Length"
        onKeyDown={handleRadioGroupKeyDown}
        className="inline-flex p-1 rounded-full bg-surface-soft w-full"
      >
        {allowedLengths.map((length) => {
          const isChecked = length === value;
          return (
            <button
              key={length}
              type="button"
              role="radio"
              aria-checked={isChecked}
              tabIndex={isChecked ? 0 : -1}
              data-testid={`reschedule-length-${length}`}
              onClick={() => onSelect(length)}
              className={`flex-1 flex flex-col items-center justify-center gap-0.5 min-h-11 px-3 rounded-full transition-colors duration-150 motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
                isChecked
                  ? "bg-heading text-background"
                  : "text-text-secondary"
              }`}
            >
              <span className="text-[15px] font-bold leading-none">
                {length} min
              </span>
              {currentCharge !== null && (
                <span className="text-xs font-semibold leading-none">
                  {formatDollars(chargeForLength(currentCharge, length))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
