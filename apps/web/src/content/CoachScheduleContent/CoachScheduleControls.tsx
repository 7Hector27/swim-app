"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type MouseEvent, type ReactNode } from "react";

import { dayViewLabel, weekRangeLabel } from "@/lib/calendarDate";

interface Props {
  date: string;
  view: "day" | "week";
  today: string;
  weekMonday: string;
  todayMonday: string;
  prevDay: string;
  nextDay: string;
  prevWeekMonday: string;
  nextWeekMonday: string;
  showCanceled: boolean;
  children: ReactNode;
}

// Toolbar + navigation wrapper for /coach/schedule. Keeps the same
// optimistic client-side nav pattern the schedule page has shipped with —
// arrow + date-picker + Today + Day/Week toggle — and adds a Show-canceled
// URL-driven toggle that mirrors the mock. The children slot renders the
// current view underneath. The toolbar itself is a single card that floats
// just under the navy hero, matching the sched3 mocks.
export default function CoachScheduleControls({
  date,
  view,
  today,
  weekMonday,
  todayMonday,
  prevDay,
  nextDay,
  prevWeekMonday,
  nextWeekMonday,
  showCanceled,
  children,
}: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [optimisticView, setOptimisticView] = useState<"day" | "week">(view);
  const [optimisticDate, setOptimisticDate] = useState(date);
  const [optimisticWeekMonday, setOptimisticWeekMonday] = useState(weekMonday);

  useEffect(() => {
    setOptimisticView(view);
    setOptimisticDate(date);
    setOptimisticWeekMonday(weekMonday);
  }, [view, date, weekMonday]);

  useEffect(() => {
    const siblingHref =
      view === "day"
        ? `/coach/schedule?view=week&date=${weekMonday}`
        : `/coach/schedule?view=day&date=${date}`;
    router.prefetch(siblingHref);
    if (view === "day") {
      router.prefetch(`/coach/schedule?view=day&date=${prevDay}`);
      router.prefetch(`/coach/schedule?view=day&date=${nextDay}`);
    } else {
      router.prefetch(`/coach/schedule?view=week&date=${prevWeekMonday}`);
      router.prefetch(`/coach/schedule?view=week&date=${nextWeekMonday}`);
    }
  }, [router, view, date, weekMonday, prevDay, nextDay, prevWeekMonday, nextWeekMonday]);

  function withCanceled(href: string): string {
    if (!showCanceled) return href;
    return href.includes("?") ? `${href}&canceled=1` : `${href}?canceled=1`;
  }

  function navigate(nextView: "day" | "week", nextDate: string, href: string) {
    setOptimisticView(nextView);
    setOptimisticDate(nextDate);
    if (nextView === "week") setOptimisticWeekMonday(nextDate);
    startTransition(() => router.push(withCanceled(href)));
  }

  function onLinkClick(
    event: MouseEvent<HTMLAnchorElement>,
    nextView: "day" | "week",
    nextDate: string,
    href: string,
  ) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    navigate(nextView, nextDate, href);
  }

  const dayLabel = dayViewLabel(optimisticDate, today);
  const weekLabel = weekRangeLabel(optimisticWeekMonday);

  const dayToggleHref = `?view=day&date=${optimisticView === "day" ? optimisticDate : date}`;
  const weekToggleHref = `?view=week&date=${optimisticWeekMonday}`;
  const todayDayHref = `?view=day&date=${today}`;
  const todayWeekHref = `?view=week&date=${todayMonday}`;
  const toggleCanceledHref = buildToggleCanceledHref(view, optimisticDate, optimisticWeekMonday, !showCanceled);

  return (
    <>
      <div className="relative z-[2] rounded-card border border-border bg-surface-raised px-4 py-3 tablet:px-5 tablet:py-3.5 flex flex-col gap-3 tablet:flex-row tablet:items-center tablet:justify-between">
        {view === "day" ? (
          <div className="flex items-center gap-2 flex-wrap">
            <ArrowButton href={withCanceled(`?view=day&date=${prevDay}`)} label="Previous day" direction="left" onClick={(event) => onLinkClick(event, "day", prevDay, `?view=day&date=${prevDay}`)} />
            <ArrowButton href={withCanceled(`?view=day&date=${nextDay}`)} label="Next day" direction="right" onClick={(event) => onLinkClick(event, "day", nextDay, `?view=day&date=${nextDay}`)} />
            <span
              className="px-1 text-xl leading-tight text-heading"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {dayLabel}
            </span>
            {optimisticDate !== today && (
              <Link
                href={withCanceled(todayDayHref)}
                onClick={(event) => onLinkClick(event, "day", today, todayDayHref)}
                className="inline-flex items-center justify-center h-9 px-4 rounded-full border border-border text-sm font-bold text-heading hover:bg-surface-soft transition-colors duration-100"
              >
                Today
              </Link>
            )}
            <DatePickerInput
              value={optimisticDate}
              onChange={(next) => navigate("day", next, `?view=day&date=${next}`)}
            />
          </div>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <ArrowButton href={withCanceled(`?view=week&date=${prevWeekMonday}`)} label="Previous week" direction="left" onClick={(event) => onLinkClick(event, "week", prevWeekMonday, `?view=week&date=${prevWeekMonday}`)} />
            <ArrowButton href={withCanceled(`?view=week&date=${nextWeekMonday}`)} label="Next week" direction="right" onClick={(event) => onLinkClick(event, "week", nextWeekMonday, `?view=week&date=${nextWeekMonday}`)} />
            <span
              className="px-1 text-xl leading-tight text-heading"
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {weekLabel}
            </span>
            {optimisticWeekMonday !== todayMonday && (
              <Link
                href={withCanceled(todayWeekHref)}
                onClick={(event) => onLinkClick(event, "week", todayMonday, todayWeekHref)}
                className="inline-flex items-center justify-center h-9 px-4 rounded-full border border-border text-sm font-bold text-heading hover:bg-surface-soft transition-colors duration-100"
              >
                Today
              </Link>
            )}
          </div>
        )}

        <div className="flex items-center gap-4 flex-wrap">
          <Link
            href={toggleCanceledHref}
            className="inline-flex items-center gap-2 text-sm font-bold text-heading"
            aria-pressed={showCanceled}
          >
            <span
              aria-hidden="true"
              className={`inline-flex h-6 w-10 items-center rounded-full p-0.5 transition-colors duration-150 ${
                showCanceled ? "bg-accent" : "bg-border"
              }`}
            >
              <span
                className={`h-5 w-5 rounded-full bg-surface-raised shadow transition-transform duration-150 ${
                  showCanceled ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </span>
            Show canceled
          </Link>

          <div
            className="inline-flex p-1 rounded-full bg-surface-soft"
            role="group"
            aria-label="Schedule view"
          >
            <Link
              href={withCanceled(dayToggleHref)}
              aria-current={optimisticView === "day" ? "page" : undefined}
              onClick={(event) => onLinkClick(event, "day", date, dayToggleHref)}
              className={`px-5 h-9 inline-flex items-center rounded-full text-sm font-extrabold transition-colors duration-100 ${
                optimisticView === "day"
                  ? "bg-section text-text-on-section"
                  : "text-text-secondary"
              }`}
            >
              Day
            </Link>
            <Link
              href={withCanceled(weekToggleHref)}
              aria-current={optimisticView === "week" ? "page" : undefined}
              onClick={(event) => onLinkClick(event, "week", optimisticWeekMonday, weekToggleHref)}
              className={`px-5 h-9 inline-flex items-center rounded-full text-sm font-extrabold transition-colors duration-100 ${
                optimisticView === "week"
                  ? "bg-section text-text-on-section"
                  : "text-text-secondary"
              }`}
            >
              Week
            </Link>
          </div>
        </div>
      </div>

      <div
        data-pending={isPending ? "true" : undefined}
        aria-busy={isPending || undefined}
        className={`transition-opacity duration-150 motion-reduce:transition-none ${
          isPending ? "opacity-60" : "opacity-100"
        }`}
      >
        {children}
      </div>
    </>
  );
}

function ArrowButton({
  href,
  label,
  direction,
  onClick,
}: {
  href: string;
  label: string;
  direction: "left" | "right";
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      onClick={onClick}
      className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-border text-heading hover:bg-surface-soft transition-colors duration-100"
    >
      {direction === "left" ? <ChevronLeftIcon /> : <ChevronRightIcon />}
    </Link>
  );
}

function DatePickerInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  // A clean calendar-icon button with an invisible native <input type="date">
  // layered on top so clicks still open the OS picker. The native input's
  // own chrome ("MM/DD/YYYY" placeholder, trailing calendar glyph, etc.)
  // is hidden via opacity-0 — only its click target remains.
  return (
    <span className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-border bg-surface-raised text-heading hover:bg-surface-soft transition-colors duration-100">
      <CalendarIcon />
      <input
        type="date"
        value={value}
        aria-label="Jump to date"
        onChange={(event) => {
          const next = event.target.value;
          if (!next) return;
          onChange(next);
        }}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-full opacity-0"
      />
    </span>
  );
}

function CalendarIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="3" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function buildToggleCanceledHref(
  view: "day" | "week",
  date: string,
  weekMonday: string,
  nextValue: boolean,
): string {
  const params = new URLSearchParams();
  params.set("view", view);
  params.set("date", view === "day" ? date : weekMonday);
  if (nextValue) params.set("canceled", "1");
  return `?${params.toString()}`;
}

function ChevronLeftIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M13 4l-6 6 6 6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChevronRightIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M7 4l6 6-6 6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
