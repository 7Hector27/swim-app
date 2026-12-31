"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CoachScheduleItem, CoachScheduleLessonItem } from "@swim-app/shared";

import CoachLessonRow from "@/components/CoachLessonRow";
import { getCoachScheduleAction } from "./actions";

type SectionResult = { ok: true; data: CoachScheduleItem[] } | { ok: false };

interface Props {
  initialItems: CoachScheduleItem[];
  today: string;
  initialResult?: SectionResult;
}

function addDays(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function dayLabel(viewDate: string, today: string): string {
  if (viewDate === today) return "Today";
  if (viewDate === addDays(today, 1)) return "Tomorrow";
  const [year, month, day] = viewDate.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function ChevronLeft() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M15 6l-6 6 6 6"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChevronRight() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M9 6l6 6-6 6"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function TodayCard({ initialItems, today, initialResult }: Props) {
  const [viewDate, setViewDate] = useState(today);
  const [items, setItems] = useState(initialItems);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    initialResult && !initialResult.ok ? "Couldn't load schedule." : null,
  );
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [showCanceled, setShowCanceled] = useState(false);
  const navIdRef = useRef(0);

  useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  async function navigate(newDate: string) {
    const navId = ++navIdRef.current;
    setViewDate(newDate);
    setIsLoading(true);
    setError(null);
    try {
      const result = await getCoachScheduleAction(newDate);
      if (navId !== navIdRef.current) return;
      if (!result.ok) {
        setError(result.error);
      } else {
        setItems(result.items);
      }
    } catch {
      if (navId !== navIdRef.current) return;
      setError("Couldn't load schedule. Please try again.");
    } finally {
      if (navId === navIdRef.current) setIsLoading(false);
    }
  }

  const label = dayLabel(viewDate, today);

  const lessonItems = useMemo(
    () => items.filter((item): item is CoachScheduleLessonItem => item.type === "lesson"),
    [items],
  );
  const canceled = useMemo(
    () => lessonItems.filter((item) => item.lesson.status === "canceled" || item.lesson.status === "declined"),
    [lessonItems],
  );
  const visible = useMemo(() => {
    if (showCanceled) return lessonItems;
    return lessonItems.filter(
      (item) => item.lesson.status !== "canceled" && item.lesson.status !== "declined",
    );
  }, [lessonItems, showCanceled]);

  // "Up next" is the earliest approved lesson starting from now. Only
  // meaningful on today's view; past days leave everything plain.
  const upNextId = useMemo(() => {
    if (nowMs === null || viewDate !== today) return null;
    const approved = visible
      .filter((item) => item.lesson.status === "approved")
      .sort((a, b) => a.lesson.startsAt.localeCompare(b.lesson.startsAt));
    const next = approved.find((item) => Date.parse(item.lesson.startsAt) >= nowMs);
    return next?.lesson.id ?? null;
  }, [visible, nowMs, viewDate, today]);

  return (
    <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6" data-testid="today-card">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-x-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              void navigate(addDays(viewDate, -1));
            }}
            aria-label="Previous day"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border text-text-secondary transition-colors duration-150 hover:border-text-secondary hover:text-text"
          >
            <ChevronLeft />
          </button>
          <h2 className="px-2 text-center font-heading text-[1.5rem] leading-tight text-heading tabular-nums">
            {label}
          </h2>
          <button
            type="button"
            onClick={() => {
              void navigate(addDays(viewDate, 1));
            }}
            aria-label="Next day"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-border text-text-secondary transition-colors duration-150 hover:border-text-secondary hover:text-text"
          >
            <ChevronRight />
          </button>
        </div>
        <Link
          href={`/coach/schedule?date=${viewDate}`}
          className="inline-flex min-h-11 items-center whitespace-nowrap text-sm font-bold text-link transition-colors duration-150 hover:text-link-hover"
        >
          Full schedule ›
        </Link>
      </header>

      {isLoading ? (
        <p className="py-4 text-sm text-text-secondary">Loading…</p>
      ) : error !== null ? (
        <div className="flex flex-col gap-3 py-4">
          <p className="text-sm text-danger">{error}</p>
          <button
            type="button"
            onClick={() => {
              void navigate(viewDate);
            }}
            className="self-start text-sm font-bold text-link hover:text-link-hover transition-colors duration-150"
          >
            Retry
          </button>
        </div>
      ) : visible.length === 0 && canceled.length === 0 ? (
        <p className="py-4 text-sm text-text-secondary">No lessons scheduled.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {visible.map((item) => (
            <CoachLessonRow
              key={item.lesson.id}
              item={item}
              isUpNext={item.lesson.id === upNextId}
            />
          ))}
          {canceled.length > 0 && (
            <div className="border-t border-border pt-3.5 text-sm text-text-secondary">
              {canceled.length === 1
                ? "1 canceled lesson hidden"
                : `${canceled.length} canceled lessons hidden`}{" "}
              ·{" "}
              <button
                type="button"
                onClick={() => setShowCanceled((prev) => !prev)}
                className="font-bold text-link transition-colors duration-150 hover:text-link-hover"
              >
                {showCanceled ? "Hide" : "Show"}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
