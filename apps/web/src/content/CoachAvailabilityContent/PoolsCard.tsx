"use client";

import { useMemo } from "react";
import Link from "next/link";
import {
  resolveDefaultPool,
  type LessonLocation,
  type PoolClosure,
  type PoolClosureYearly,
} from "@swim-app/shared";

import { formatDateRangeLA } from "./availabilityFormat";

interface Props {
  initialLocations: LessonLocation[];
  closures: PoolClosure[];
  yearlyClosures: PoolClosureYearly[];
  todayIso: string;
}

const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatYearly(closure: PoolClosureYearly): string {
  const start = `${MONTH_LABELS[closure.startMonth - 1]} ${closure.startDay}`;
  const end = `${MONTH_LABELS[closure.endMonth - 1]} ${closure.endDay}`;
  return `Every year: ${start} to ${end}`;
}

export default function PoolsCard({
  initialLocations,
  closures,
  yearlyClosures,
  todayIso,
}: Props) {
  // Managing pools lives on /coach/pools. This card is read-only: it shows
  // the current priority order, which pool is today's resolver winner, and
  // every upcoming closure (one-off + yearly) so Jason sees the full shape
  // of the schedule without leaving Availability.
  const defaultForToday = useMemo(
    () =>
      resolveDefaultPool({
        pools: initialLocations,
        oneOffClosures: closures,
        yearlyClosures,
        forDateLA: todayIso,
      }),
    [initialLocations, closures, yearlyClosures, todayIso],
  );

  const oneOffsByPool = useMemo(() => {
    const map = new Map<string, PoolClosure[]>();
    for (const closure of closures) {
      if (closure.endDate < todayIso) continue;
      const list = map.get(closure.locationId) ?? [];
      list.push(closure);
      map.set(closure.locationId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startDate.localeCompare(b.startDate));
    }
    return map;
  }, [closures, todayIso]);

  const yearlyByPool = useMemo(() => {
    const map = new Map<string, PoolClosureYearly[]>();
    for (const closure of yearlyClosures) {
      const list = map.get(closure.locationId) ?? [];
      list.push(closure);
      map.set(closure.locationId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        a.startMonth === b.startMonth ? a.startDay - b.startDay : a.startMonth - b.startMonth,
      );
    }
    return map;
  }, [yearlyClosures]);

  if (initialLocations.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="pools-heading"
      className="rounded-card border border-border bg-background p-5 flex flex-col gap-4"
    >
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex flex-col gap-1">
          <h2
            id="pools-heading"
            className="text-base font-heading font-semibold text-heading"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            Pools
          </h2>
          <p className="text-sm text-text-secondary">
            Priority order with upcoming closures.
          </p>
        </div>
        <Link
          href="/coach/pools"
          className="inline-flex items-center justify-center h-9 px-3 rounded-button border border-border text-text-secondary text-xs font-semibold transition-colors duration-150 hover:border-text-secondary hover:text-text"
        >
          Manage pools
        </Link>
      </div>

      <ul className="flex flex-col divide-y divide-border">
        {initialLocations.map((location) => {
          const onePool = oneOffsByPool.get(location.id) ?? [];
          const yearlyPool = yearlyByPool.get(location.id) ?? [];
          const isDefaultToday = location.id === defaultForToday;
          return (
            <li key={location.id} className="py-3 flex flex-col gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-text truncate">
                  {location.name}
                </span>
                {isDefaultToday && (
                  <span className="text-[10px] font-bold uppercase tracking-wider text-accent">
                    Default for today
                  </span>
                )}
                {!location.isActive && (
                  <span className="text-[10px] font-bold uppercase tracking-wider text-text-secondary bg-surface-soft rounded-full px-2 py-0.5">
                    Hidden
                  </span>
                )}
              </div>

              {(onePool.length > 0 || yearlyPool.length > 0) && (
                <ul className="flex flex-col gap-1 pl-4">
                  {onePool.map((closure) => (
                    <li
                      key={closure.id}
                      className="text-xs text-text-secondary"
                    >
                      {formatDateRangeLA(closure.startDate, closure.endDate)}
                      {closure.note && closure.note.length > 0 ? ` · ${closure.note}` : ""}
                    </li>
                  ))}
                  {yearlyPool.map((closure) => (
                    <li
                      key={closure.id}
                      className="text-xs text-text-secondary"
                    >
                      {formatYearly(closure)}
                      {closure.note && closure.note.length > 0 ? ` · ${closure.note}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
