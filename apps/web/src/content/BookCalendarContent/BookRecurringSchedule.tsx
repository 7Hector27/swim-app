"use client";

import { formatLaTime, laDateFromIso, pickReasonCopy } from "./batchHelpers";
import type { ScheduleRow } from "./bookingRules";
import { formatDayLabel } from "./helpers";

interface Props {
  rows: readonly ScheduleRow[];
  // Set when the check itself failed, so no row can claim to be open.
  hasCheckFailed: boolean;
  bookingMinAdvanceHours: number | null;
}

function headerCopy(rows: readonly ScheduleRow[], hasCheckFailed: boolean): string {
  const lessonsCopy = `${rows.length} lesson${rows.length === 1 ? "" : "s"}`;
  if (rows.some((row) => row.status === "checking")) {
    return hasCheckFailed ? lessonsCopy : "Checking each week\u2026";
  }
  const openCount = rows.filter((row) => row.status === "open").length;
  return `${openCount} of ${rows.length} open`;
}

// Schedule preview card for recurring v2. A row gets its green check only
// after the server has checked that week. Weeks that can't be booked say why;
// skipped ones get a "Full, skipped" pill and a footer in plain language.
export default function BookRecurringSchedule({
  rows,
  hasCheckFailed,
  bookingMinAdvanceHours,
}: Props) {
  if (rows.length === 0) return null;

  const skippedRows = rows.filter((row) => row.status === "skipped");
  const unavailableCount = rows.filter((row) => row.status === "unavailable").length;

  return (
    <section
      aria-label="Your schedule"
      data-testid="recurring-schedule"
      className="rounded-card border border-border bg-surface-raised"
    >
      <div className="flex items-baseline justify-between px-4 tablet:px-[18px] py-4">
        <span className="text-xs font-bold tracking-[0.08em] uppercase text-text-secondary">
          Your schedule
        </span>
        <span role="status" className="text-sm text-text-secondary">
          {headerCopy(rows, hasCheckFailed)}
        </span>
      </div>
      <ul className="flex flex-col">
        {rows.map((row) => (
          <li
            key={row.startsAt}
            className="flex items-center gap-3 px-4 tablet:px-[18px] py-3 border-t border-border"
            data-status={row.status}
          >
            {row.status === "checking" ? (
              <span
                aria-hidden="true"
                className="flex-none w-7 h-7 rounded-full border-[1.5px] border-dashed border-border"
              />
            ) : row.status !== "open" ? (
              <span
                aria-hidden="true"
                className="flex-none inline-flex items-center justify-center w-7 h-7 rounded-full border-[1.5px] border-danger text-danger text-sm font-bold"
              >
                !
              </span>
            ) : (
              <span
                aria-hidden="true"
                className="flex-none inline-flex items-center justify-center w-7 h-7 rounded-full bg-success/15 text-success"
              >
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
              </span>
            )}
            <span
              className={
                "flex-1 min-w-0 text-[15px] font-bold" +
                (row.status === "skipped" ? " text-text-secondary" : " text-heading")
              }
            >
              {formatDayLabel(laDateFromIso(row.startsAt))}
              {row.status === "unavailable" && row.state !== undefined && (
                <span className="block text-sm font-semibold text-danger">
                  {pickReasonCopy(row.state, bookingMinAdvanceHours)}
                </span>
              )}
            </span>
            {row.status === "skipped" ? (
              <span className="inline-flex items-center h-[26px] px-2.5 rounded-button border border-danger text-danger text-xs font-bold">
                Full, skipped
              </span>
            ) : (
              <span
                className="text-sm font-semibold text-heading tabular-nums"
              >
                {formatLaTime(row.startsAt)}
              </span>
            )}
          </li>
        ))}
      </ul>
      {unavailableCount > 0 && (
        <p className="px-4 tablet:px-[18px] py-3 border-t border-border text-[13px] text-text-secondary">
          {unavailableCount === 1
            ? "One week can\u2019t be booked at this time. You can change or skip it before you book."
            : `${unavailableCount} weeks can\u2019t be booked at this time. You can change or skip them before you book.`}
        </p>
      )}
      {skippedRows.length > 0 && (
        <p className="px-4 tablet:px-[18px] py-3 border-t border-border text-[13px] text-text-secondary">
          {buildSkippedFooter(skippedRows)}
        </p>
      )}
    </section>
  );
}

// Natural-language footer for the "Your schedule" card. Reads from the
// real skipped rows so the copy matches what the user sees in the list —
// 1 skipped: "Jan 12 is already full, so it's skipped. You can book a
// makeup for that week."
// 2+ skipped: "Jan 12, Jan 19, and Jan 26 are already full, so they're
// skipped. You can book makeups for those weeks." Oxford comma on 3+.
function buildSkippedFooter(rows: readonly ScheduleRow[]): string {
  const labels = rows.map((row) => formatDayLabel(laDateFromIso(row.startsAt)));
  const joined = joinOxford(labels);
  if (rows.length === 1) {
    return `${joined} is already full, so it\u2019s skipped. You can book a makeup for that week.`;
  }
  return `${joined} are already full, so they\u2019re skipped. You can book makeups for those weeks.`;
}

function joinOxford(items: readonly string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  const head = items.slice(0, -1).join(", ");
  const tail = items[items.length - 1];
  return `${head}, and ${tail}`;
}
