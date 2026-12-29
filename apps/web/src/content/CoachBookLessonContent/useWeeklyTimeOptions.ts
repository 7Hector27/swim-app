"use client";

// Start times for the Weekly "At" select, taken from the coach's hours on
// that weekday. Falls back to a plain daytime list when the first week is a
// day off or fails to load.

import { useEffect, useState } from "react";
import type { LessonDurationMinutes } from "@swim-app/shared";

import { laTimeOfIso, openStarts, timeOptionsFor } from "@/components/CoachTimePicker/helpers";
import { mondayOf } from "@/lib/calendarDate";
import { fetchCoachRangeAction } from "./actions";

const FALLBACK_TIMES = timeOptionsFor("", "today", 0).filter(
  (time) => time >= "07:00" && time <= "20:45",
);

interface TimeOptions {
  key: string;
  times: string[];
  firstOpen: string | null;
}

export function useWeeklyTimeOptions(input: {
  isActive: boolean;
  date: string;
  locationId: string | null;
  durationMinutes: LessonDurationMinutes;
}): { times: string[]; defaultTime: string | null } {
  const { isActive, date, locationId, durationMinutes } = input;
  const [options, setOptions] = useState<TimeOptions | null>(null);
  const key = `${locationId}|${durationMinutes}|${date}`;

  useEffect(() => {
    if (!isActive || locationId === null) return;
    let cancelled = false;
    void (async () => {
      const week = await fetchCoachRangeAction({
        date: mondayOf(date),
        durationMinutes,
        locationId,
      }).catch(() => null);
      if (cancelled) return;
      const day = week?.days.find((candidate) => candidate.date === date) ?? null;
      const times = day === null ? [] : day.slots.map((slot) => laTimeOfIso(slot.startsAt));
      const firstOpen = openStarts(day)[0];
      setOptions({
        key,
        times: times.length > 0 ? times : FALLBACK_TIMES,
        firstOpen: firstOpen === undefined ? null : laTimeOfIso(firstOpen),
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [isActive, date, locationId, durationMinutes, key]);

  if (options === null || options.key !== key) return { times: [], defaultTime: null };
  return { times: options.times, defaultTime: options.firstOpen ?? options.times[0] ?? null };
}
