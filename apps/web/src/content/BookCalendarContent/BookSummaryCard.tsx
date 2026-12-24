"use client";

import PendingLabel from "@/components/PendingLabel";
import { formatDollars } from "@/lib/formatDollars";

import {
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
  swimmers: readonly Swimmer[];
  poolName: string;
  needsApproval: boolean;
  bookingMinAdvanceHours: number | null;
  balanceCents: number | null;
  totalPriceCents: number;
  onConfirm: () => void;
  isConfirming: boolean;
  onAddFunds?: () => void;
}

const LA_TZ = "America/Los_Angeles";

export default function BookSummaryCard({
  selectedStartsAt,
  tooSoon,
  durationMinutes,
  swimmerIds,
  swimmers,
  poolName,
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

  const names = resolveFirstNames(swimmerIds, swimmers);
  const namesText = formatSwimmerListShort(names);
  const swimmerLabel =
    namesText.length > 0
      ? namesText
      : hasSwimmers
        ? `${swimmerIds.length} swimmer${swimmerIds.length === 1 ? "" : "s"}`
        : "Pick who's swimming";

  const showBalanceLine = balanceCents !== null && hasSelection && hasSwimmers;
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
      <p className="mt-3 text-base font-bold text-heading">
        {swimmerLabel} &middot; {durationMinutes} min
      </p>
      <p className="text-sm text-text-secondary">{poolName}</p>

      <div className="mt-3.5 p-3.5 rounded-[14px] bg-surface-soft">
        {hasSelection ? (
          <>
            <p
              className="font-heading text-[20px] text-heading"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {formatDateOnly(selectedStartsAt)}
            </p>
            <p
              className="mt-0.5 text-[15px] text-text"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {formatTimeRange(selectedStartsAt, durationMinutes)}
            </p>
          </>
        ) : (
          <>
            <p className="font-heading text-[20px] text-text-secondary">Pick a time</p>
            <p className="mt-0.5 text-sm text-text-secondary">
              {tooSoon ? buildTooSoonLabel(bookingMinAdvanceHours) : "No time picked yet"}
            </p>
          </>
        )}
      </div>

      <div className="my-4 flex flex-col gap-2">
        <div className="flex items-baseline justify-between text-[15px]">
          <span className="text-text-secondary">Price</span>
          <b
            className="text-heading"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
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
        {needsApproval && hasSelection && (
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
            ? " bg-button-primary-background text-button-primary-text"
            : " bg-border text-text-secondary cursor-default")
        }
      >
        <PendingLabel
          isPending={isConfirming}
          label="Confirm booking"
          pendingLabel={"Booking\u2026"}
        />
      </button>
    </aside>
  );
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

function formatDateOnly(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: LA_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
}

function formatTimeRange(iso: string, durationMinutes: number): string {
  const start = new Date(iso);
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const fmt = (date: Date) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone: LA_TZ,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(date);
  const startStr = fmt(start);
  const endStr = fmt(end);
  const startMeridiem = startStr.slice(-2);
  const endMeridiem = endStr.slice(-2);
  if (startMeridiem === endMeridiem) {
    return `${startStr.slice(0, -3)} to ${endStr}`;
  }
  return `${startStr} to ${endStr}`;
}

function buildTooSoonLabel(bookingMinAdvanceHours: number | null): string {
  if (bookingMinAdvanceHours === null) return "Too close to the lesson";
  const unit = bookingMinAdvanceHours === 1 ? "hour" : "hours";
  return `Less than ${bookingMinAdvanceHours} ${unit} away`;
}
