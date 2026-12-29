"use client";

import type { ReactNode } from "react";
import type { CoachBookingWarnings, CoachChargeType } from "@swim-app/shared";

import PendingLabel from "@/components/PendingLabel";
import { formatDollars } from "@/lib/formatDollars";
import BookingCard from "./BookingCard";
import ChoiceGroup from "./ChoiceGroup";
import SwimmerLine from "./SwimmerLine";

interface Props {
  title: string;
  swimmerNames: string[];
  // Under the name: the family, plus pool and length in the batch modes.
  detailLine: string;
  isPlural: boolean;
  // Dates, picks, or the weekly rule.
  children: ReactNode;
  chargeType: CoachChargeType;
  chargeCents: number;
  // Null when the balance couldn't be loaded. The server still checks it.
  balanceCents: number | null;
  warnings: WarningList | null;
  errorMessage: string | null;
  buttonLabel: string;
  canBook: boolean;
  isSubmitting: boolean;
  onChangeWho: () => void;
  onChargeTypeChange: (chargeType: CoachChargeType) => void;
  onBook: () => void;
}

export interface WarningList {
  keys: (keyof CoachBookingWarnings)[];
  copy: Record<keyof CoachBookingWarnings, string>;
  acknowledged: CoachBookingWarnings;
  onToggle: (key: keyof CoachBookingWarnings) => void;
}

export default function SummaryCard({
  title,
  swimmerNames,
  detailLine,
  isPlural,
  children,
  chargeType,
  chargeCents,
  balanceCents,
  warnings,
  errorMessage,
  buttonLabel,
  canBook,
  isSubmitting,
  onChangeWho,
  onChargeTypeChange,
  onBook,
}: Props) {
  const isCharging = chargeType === "balance";
  const isShort = isCharging && balanceCents !== null && chargeCents > balanceCents;
  const isUnacknowledged =
    warnings !== null && warnings.keys.some((key) => !warnings.acknowledged[key]);

  return (
    <BookingCard labelledBy="summary-heading" className="w-full desktop:w-[340px] desktop:flex-none">
      <h2 id="summary-heading" className="text-2xl text-heading">
        {title}
      </h2>
      <div className="mt-3 flex items-center justify-between gap-3">
        <SwimmerLine names={swimmerNames} detailLine={detailLine} />
        <button
          type="button"
          onClick={onChangeWho}
          className="min-h-11 flex-none text-sm font-bold text-link hover:text-link-hover"
        >
          Change
        </button>
      </div>

      <div className="mt-2">{children}</div>

      <h3 className="mb-2 mt-5 font-body text-xs font-bold uppercase tracking-[0.08em] text-text-secondary">
        Payment
      </h3>
      <ChoiceGroup
        label="Payment"
        look="segments"
        choices={[
          { value: "balance", label: `Charge ${formatDollars(chargeCents)}` },
          { value: "free", label: isPlural ? "Free lessons" : "Free lesson" },
        ]}
        value={chargeType}
        onChange={onChargeTypeChange}
      />
      <p className="mt-2.5 text-sm text-text-secondary" data-testid="balance-line">
        {!isCharging
          ? "Nothing is charged."
          : balanceCents === null
            ? "This comes out of the family's balance."
            : isShort
              ? `The balance is ${formatDollars(balanceCents)}.`
              : `Balance goes from ${formatDollars(balanceCents)} to ${formatDollars(balanceCents - chargeCents)}.`}
      </p>
      {isShort && (
        <p role="alert" className="mt-1 text-sm font-semibold text-danger">
          That&apos;s {formatDollars(chargeCents - (balanceCents ?? 0))} short. Add funds first or
          book it free.
        </p>
      )}

      {warnings !== null && (
        <fieldset className="mt-4 rounded-[14px] bg-pending-soft p-4">
          <legend className="sr-only">Check these before booking</legend>
          <p role="alert" className="text-sm font-bold text-pending-text">
            Check these before booking
          </p>
          {warnings.keys.map((key) => (
            <label key={key} className="mt-1 flex min-h-11 items-center gap-3 text-sm text-text">
              <input
                type="checkbox"
                checked={warnings.acknowledged[key]}
                onChange={() => warnings.onToggle(key)}
                className="h-5 w-5 flex-none accent-[color:var(--color-accent)]"
              />
              {warnings.copy[key]}
            </label>
          ))}
        </fieldset>
      )}
      {errorMessage !== null && (
        <p role="alert" className="mt-4 text-sm font-semibold text-danger">
          {errorMessage}
        </p>
      )}

      <button
        type="button"
        disabled={!canBook || isShort || isUnacknowledged || isSubmitting}
        onClick={onBook}
        className="mt-4 inline-flex min-h-[52px] w-full items-center justify-center rounded-button bg-button-primary-background px-5 text-base font-bold text-button-primary-text transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100 motion-reduce:transition-none"
      >
        <PendingLabel
          isPending={isSubmitting}
          label={warnings === null ? buttonLabel : `${buttonLabel} anyway`}
          pendingLabel="Booking…"
        />
      </button>
      <p className="mt-3 text-center text-xs text-text-secondary">
        {isPlural
          ? "The family gets one email with every date."
          : "The family gets a confirmation email."}
      </p>
    </BookingCard>
  );
}
