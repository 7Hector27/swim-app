"use client";

export type MonthDayCellState = "open" | "closed" | "past" | "not_open_yet";

export interface MonthDayCellData {
  date: string;
  state: MonthDayCellState;
  openCount: number;
  totalCount: number;
  isCurrentMonth: boolean;
  // Populated when the selected pool has a closure covering this date. The
  // cell renders a "Pool closed" treatment (plus the optional note) instead
  // of the fully-booked or regular open/closed state.
  poolClosure?: { note: string | null };
}

interface Props {
  cell: MonthDayCellData;
  todayStr: string;
  onDayClick: (date: string) => void;
}

function getDayNumber(dateStr: string): number {
  return new Date(`${dateStr}T12:00:00`).getDate();
}

// "Tuesday, January 5", so a screen reader says the day and not the digits.
function spokenDate(dateStr: string): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date(`${dateStr}T12:00:00`));
}

// Phone cells are about 35px wide, so they only carry what a parent acts on.
function phoneLabel(cell: MonthDayCellData): string {
  if (cell.poolClosure !== undefined || cell.state !== "open") return "";
  return cell.openCount === 0 ? "Full" : `${cell.openCount} open`;
}

function stateLabel(cell: MonthDayCellData, isToday: boolean): string {
  const prefix = isToday ? "Today · " : "";
  if (cell.poolClosure) return `${prefix}Pool closed`;
  if (cell.state === "past") return `${prefix}Past`;
  if (cell.state === "closed") return `${prefix}Closed`;
  if (cell.state === "not_open_yet") return `${prefix}Not open yet`;
  if (cell.openCount === 0) return `${prefix}Full`;
  return `${prefix}${cell.openCount} of ${cell.totalCount} open`;
}

export default function MonthDayCell({ cell, todayStr, onDayClick }: Props) {
  const isToday = cell.date === todayStr;
  const fillPercent =
    cell.totalCount > 0
      ? Math.round((cell.openCount / cell.totalCount) * 100)
      : 0;

  const isInteractive =
    cell.poolClosure === undefined && cell.state === "open" && cell.openCount > 0;

  const baseClasses = `bg-background flex flex-col min-w-0 px-0.5 py-2 tablet:p-2 min-h-[72px] items-center tablet:items-start text-center tablet:text-left w-full transition-colors duration-100 motion-reduce:transition-none ${
    cell.isCurrentMonth ? "" : "opacity-40"
  } ${isToday ? "ring-2 ring-inset ring-accent" : ""} ${
    isInteractive ? "hover:bg-surface-soft cursor-pointer active:scale-[0.98] motion-reduce:transform-none" : "cursor-not-allowed"
  }`;

  return (
    <button
      type="button"
      onClick={() => onDayClick(cell.date)}
      disabled={!isInteractive}
      aria-label={`${spokenDate(cell.date)}${isToday ? ", today" : ""}, ${stateLabel(cell, false)}`}
      aria-current={isToday ? "date" : undefined}
      className={baseClasses}
    >
      <span className="text-lg tablet:text-xl font-bold text-heading leading-none">
        {getDayNumber(cell.date)}
      </span>
      <span className="tablet:hidden text-[11px] text-text-secondary mt-1 leading-tight">
        {phoneLabel(cell)}
      </span>
      <span className="hidden tablet:inline text-xs text-text-secondary mt-1 leading-tight">
        {stateLabel(cell, isToday)}
      </span>
      <div className="mt-auto pt-2 px-1 tablet:px-0 flex w-full">
        <div
          className="h-[3px] bg-accent rounded-full"
          style={{ width: `${fillPercent}%` }}
        />
        <div
          className="h-[3px] bg-border rounded-full flex-1"
        />
      </div>
    </button>
  );
}
