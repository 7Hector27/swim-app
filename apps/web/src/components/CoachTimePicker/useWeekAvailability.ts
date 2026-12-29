"use client";

// Week-by-week availability with a small cache. Entries are keyed by pool,
// length, and week, so switching pool or length can never show times from
// the previous combination. A cached week shows at once and refreshes in
// the background.

import { useCallback, useEffect, useRef, useState } from "react";
import type { LessonDurationMinutes, WeekAvailabilityResponse } from "@swim-app/shared";

import { addDays } from "@/lib/calendarDate";

export interface FetchWeekArgs {
  date: string;
  durationMinutes: LessonDurationMinutes;
  locationId: string;
}

export type FetchWeek = (args: FetchWeekArgs) => Promise<WeekAvailabilityResponse | null>;

interface Config {
  monday: string;
  locationId: string | null;
  durationMinutes: LessonDurationMinutes;
  // Last LA date coaches can browse to. Null skips the next-week prefetch.
  lastDate: string | null;
  fetchWeek: FetchWeek;
  // Bump to refetch after the server says a time was taken.
  refreshToken: number;
}

export interface WeekAvailability {
  week: WeekAvailabilityResponse | null;
  isLoading: boolean;
  hasError: boolean;
  retry: () => void;
  // Loads another week for the same pool and length, from cache if present.
  loadWeek: (monday: string) => Promise<WeekAvailabilityResponse | null>;
}

export function useWeekAvailability({
  monday,
  locationId,
  durationMinutes,
  lastDate,
  fetchWeek,
  refreshToken,
}: Config): WeekAvailability {
  const [weeks, setWeeks] = useState<ReadonlyMap<string, WeekAvailabilityResponse>>(new Map());
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const weeksRef = useRef(weeks);
  const fetchWeekRef = useRef(fetchWeek);
  useEffect(() => {
    fetchWeekRef.current = fetchWeek;
  }, [fetchWeek]);

  const fetchAndStore = useCallback(
    async (targetMonday: string): Promise<WeekAvailabilityResponse | null> => {
      if (locationId === null) return null;
      const result = await fetchWeekRef
        .current({ date: targetMonday, durationMinutes, locationId })
        .catch(() => null);
      if (result === null) return null;
      const next = new Map(weeksRef.current);
      next.set(`${locationId}|${durationMinutes}|${targetMonday}`, result);
      weeksRef.current = next;
      setWeeks(next);
      return result;
    },
    [locationId, durationMinutes],
  );

  const loadWeek = useCallback(
    async (targetMonday: string) =>
      weeksRef.current.get(`${locationId}|${durationMinutes}|${targetMonday}`) ??
      fetchAndStore(targetMonday),
    [locationId, durationMinutes, fetchAndStore],
  );

  const key = `${locationId}|${durationMinutes}|${monday}`;

  useEffect(() => {
    if (locationId === null) return;
    let cancelled = false;
    void (async () => {
      const result = await fetchAndStore(monday);
      if (cancelled) return;
      setFailedKey(result === null ? `${locationId}|${durationMinutes}|${monday}` : null);
      const nextMonday = addDays(monday, 7);
      if (result !== null && lastDate !== null && nextMonday <= lastDate) {
        void loadWeek(nextMonday);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [monday, locationId, durationMinutes, lastDate, fetchAndStore, loadWeek, refreshToken, retryCount]);

  const hasError = failedKey === key;
  const week = hasError ? null : (weeks.get(key) ?? null);

  return {
    week,
    isLoading: week === null && !hasError,
    hasError,
    retry: () => {
      setFailedKey(null);
      setRetryCount((count) => count + 1);
    },
    loadWeek,
  };
}
