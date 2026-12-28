"use client";

import { useMemo } from "react";
import type { CoachWeekScheduleDay } from "@swim-app/shared";

import InlineError from "@/components/InlineError";

type SectionResult = { ok: true; data: CoachWeekScheduleDay[] } | { ok: false };

interface Props {
  // Week starts on Monday in the mock; the API returns 7 days starting
  // at the provided startDate. Caller passes the LA Monday for the
  // calendar week that contains "today".
  initialResult: SectionResult;
  todayDate: string;
  weekStartDate: string;
}

function parseLaDate(dateStr: string): Date {
  const [year, month, day] = dateStr.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day));
}

function formatLabel(dateStr: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).format(parseLaDate(dateStr));
}

function dayLetter(index: number): string {
  // Monday-first week; index 0 = Mon … 6 = Sun. The mock uses single
  // letters: M T W T F S S.
  return ["M", "T", "W", "T", "F", "S", "S"][index] ?? "";
}

function addDays(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function roundHoursToOneDecimal(minutes: number): string {
  const hours = minutes / 60;
  if (Number.isInteger(hours)) return `${hours}`;
  return hours.toFixed(1);
}

export default function ThisWeekCard({ initialResult, todayDate, weekStartDate }: Props) {
  // Build a 7-slot array (Mon-Sun) regardless of what the response had.
  const slots = useMemo(() => {
    const byDate = new Map<string, CoachWeekScheduleDay>();
    if (initialResult.ok) {
      for (const day of initialResult.data) {
        byDate.set(day.date, day);
      }
    }
    return Array.from({ length: 7 }, (_, index) => {
      const date = addDays(weekStartDate, index);
      const match = byDate.get(date);
      const items = match ? match.items : [];
      const canceled = items.filter(
        (item) =>
          item.lesson.status === "canceled" || item.lesson.status === "declined",
      ).length;
      const active = items.length - canceled;
      const totalMinutes = items
        .filter(
          (item) =>
            item.lesson.status !== "canceled" && item.lesson.status !== "declined",
        )
        .reduce((sum, item) => sum + item.lesson.durationMinutes, 0);
      return { date, index, canceled, active, totalMinutes };
    });
  }, [initialResult, weekStartDate]);

  const peak = Math.max(1, ...slots.map((slot) => slot.active));
  const totalActive = slots.reduce((sum, slot) => sum + slot.active, 0);
  const totalCanceled = slots.reduce((sum, slot) => sum + slot.canceled, 0);
  const totalMinutes = slots.reduce((sum, slot) => sum + slot.totalMinutes, 0);
  const endDate = addDays(weekStartDate, 6);

  if (!initialResult.ok) {
    return (
      <section className="rounded-card border border-border bg-surface-raised p-5" data-testid="this-week-card">
        <div className="flex items-center justify-between">
          <h2 className="font-heading text-[1.375rem] leading-tight text-heading">This week</h2>
        </div>
        <div className="mt-3">
          <InlineError message="Couldn't load this week." reloadOnRetry />
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6" data-testid="this-week-card">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-heading text-[1.375rem] leading-tight text-heading">This week</h2>
        <span className="text-sm text-text-secondary">
          {formatLabel(weekStartDate)} to {formatLabel(endDate)}
        </span>
      </div>
      <div className="mt-4 flex h-24 items-end gap-1.5">
        {slots.map((slot) => {
          const barHeightPct = slot.active === 0 ? 4 : (slot.active / peak) * 66;
          const isToday = slot.date === todayDate;
          const isPastEmpty = slot.active === 0;
          const bgClass = isToday
            ? "bg-accent"
            : isPastEmpty
              ? "bg-surface-soft"
              : "bg-[color-mix(in_srgb,var(--color-accent)_14%,var(--color-surface-raised))]";
          const letterClass = isToday ? "text-accent" : "text-text-secondary";
          return (
            <div key={slot.date} className="flex flex-1 flex-col items-center gap-1.5">
              <span className="text-xs font-extrabold tabular-nums text-heading">
                {slot.active > 0 ? slot.active : ""}
              </span>
              <div
                className={`w-full max-w-[26px] rounded-md ${bgClass}`}
                style={{ height: `${Math.max(4, barHeightPct)}px` }}
                aria-label={`${dayLetter(slot.index)}: ${slot.active} lessons`}
              />
              <span className={`text-xs font-bold ${letterClass}`}>{dayLetter(slot.index)}</span>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-sm text-text-secondary">
        {totalActive} {totalActive === 1 ? "lesson" : "lessons"} · {totalCanceled} canceled ·{" "}
        {roundHoursToOneDecimal(totalMinutes)} hours
      </p>
    </section>
  );
}
