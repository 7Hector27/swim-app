import Link from "next/link";
import type {
  CoachScheduleItem,
  CoachScheduleLessonItem,
  CoachWeekScheduleDay,
  TeachingWindow,
} from "@swim-app/shared";
import { addDays, shortDayLabel } from "@/lib/calendarDate";
import CoachLessonRow from "@/components/CoachLessonRow";
import {
  bookedMinutes,
  computeOpenBlocks,
  formatHours,
  formatMinutesAsTime,
  formatOpenDuration,
  laIsoForMinute,
  pickLessonItems,
  teachingMinutes,
  type OpenBlock,
} from "./helpers";

interface Props {
  date: string;
  today: string;
  items: CoachScheduleItem[];
  teachingWindows: TeachingWindow[];
  // Used to render the 7-day strip at the top of the day view with each
  // day's lesson count. Comes from the week-schedule response already
  // materialized by the server component.
  weekDays: CoachWeekScheduleDay[];
  showCanceled: boolean;
}

export default function DayView({
  date,
  today,
  items,
  teachingWindows,
  weekDays,
  showCanceled,
}: Props) {
  const lessons = pickLessonItems(items);
  const visibleLessons = lessons.filter((item) => {
    if (showCanceled) return true;
    const status = item.lesson.status;
    return status !== "canceled" && status !== "declined";
  });
  const hiddenCanceledCount =
    lessons.length - visibleLessons.length;

  const openBlocks = computeOpenBlocks(
    teachingWindows,
    lessons.map((item) => ({
      startsAt: item.lesson.startsAt,
      durationMinutes: item.lesson.durationMinutes,
      status: item.lesson.status,
    })),
  );

  const booked = bookedMinutes(lessons.map((item) => item.lesson));
  const totalTeaching = teachingMinutes(teachingWindows);
  const openTotal = Math.max(0, totalTeaching - booked);

  // Day-view strip reads from the week-schedule response the parent now
  // fetches regardless of view. Each tile shows the pending+approved
  // lesson count, "Off" when the day has no teaching windows, or "None"
  // when the coach is available but nothing is booked.
  const stripDates = [0, 1, 2, 3, 4, 5, 6].map((offset) =>
    addDays(addDays(date, -dayOffsetFromMonday(date)), offset),
  );
  const stripInfoByDate = new Map<string, { count: number; isOff: boolean }>();
  for (const day of weekDays) {
    const count = day.items.filter(
      (item) =>
        item.lesson.status === "pending" || item.lesson.status === "approved",
    ).length;
    stripInfoByDate.set(day.date, {
      count,
      isOff: day.teachingWindows.length === 0,
    });
  }

  // Interleave open-time rows between lessons chronologically. Each row
  // is keyed by its start minute so a re-render doesn't scramble them.
  const sortedLessons = [...visibleLessons].sort((a, b) =>
    a.lesson.startsAt.localeCompare(b.lesson.startsAt),
  );
  const timeline = buildTimeline(sortedLessons, openBlocks, date);

  return (
    <div className="flex flex-col gap-4">
      <DayStrip
        stripDates={stripDates}
        date={date}
        stripInfoByDate={stripInfoByDate}
      />

      <section className="rounded-card border border-border bg-surface-raised p-5 tablet:px-6 tablet:py-5">
        <header className="mb-2 flex items-center justify-between gap-3">
          <h2 className="text-2xl text-heading">
            {formatDayHeading(date, today)}
          </h2>
          <span className="text-sm text-text-secondary">
            {buildDayCardMeta({ booked, totalTeaching, openTotal, teachingWindows })}
          </span>
        </header>

        {timeline.length === 0 && teachingWindows.length === 0 && (
          <p className="py-6 text-center text-sm text-text-secondary">
            Day off.
          </p>
        )}
        {timeline.length === 0 && teachingWindows.length > 0 && (
          <p className="py-6 text-center text-sm text-text-secondary">
            Nothing booked.
          </p>
        )}

        <div className="flex flex-col">
          {timeline.map((row) =>
            row.type === "lesson" ? (
              <CoachLessonRow key={`lesson-${row.item.lesson.id}`} item={row.item} />
            ) : (
              <OpenTimeRow
                key={`open-${row.block.startMinutes}`}
                block={row.block}
                date={date}
              />
            ),
          )}
        </div>

        {hiddenCanceledCount > 0 && (
          <div className="mt-3 border-t border-border pt-3 text-sm text-text-secondary">
            {hiddenCanceledCount === 1
              ? "1 canceled lesson hidden"
              : `${hiddenCanceledCount} canceled lessons hidden`}{" "}
            ·{" "}
            <Link
              href={buildShowCanceledHref(date, true)}
              className="font-bold text-accent hover:underline"
            >
              Show
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}

// Day-card meta line. Three shapes:
//   "<booked> of <teaching> hrs booked · <open> hrs open" — normal teaching day
//   "Day off" — teaching window empty, nothing booked
//   "<booked> hrs booked · Day off" — teaching window empty but lessons exist
//     (coach held a session outside his usual hours)
function buildDayCardMeta({
  booked,
  totalTeaching,
  openTotal,
  teachingWindows,
}: {
  booked: number;
  totalTeaching: number;
  openTotal: number;
  teachingWindows: TeachingWindow[];
}): string {
  if (teachingWindows.length === 0) {
    if (booked === 0) return "Day off";
    return `${formatHours(booked)} hrs booked · Day off`;
  }
  return `${formatHours(booked)} of ${formatHours(totalTeaching)} hrs booked · ${formatHours(openTotal)} hrs open`;
}

function OpenTimeRow({ block, date }: { block: OpenBlock; date: string }) {
  const startIso = laIsoForMinute(date, block.startMinutes);
  const bookHref = `/coach/book?date=${date}&start=${encodeURIComponent(startIso)}`;
  return (
    <div className="my-1.5 flex flex-col gap-3 rounded-card border-[1.5px] border-dashed border-border px-4 py-3 tablet:grid tablet:grid-cols-[96px_1fr_auto] tablet:items-center tablet:gap-5">
      <div>
        <div className="text-sm font-extrabold text-text-secondary">
          {formatMinutesAsTime(block.startMinutes)}
        </div>
        <div className="text-xs font-bold text-text-secondary">
          {formatOpenDuration(block.endMinutes - block.startMinutes)} open
        </div>
      </div>
      <p className="text-sm text-text-secondary">
        Open until {formatMinutesAsTime(block.endMinutes)}. Nothing booked.
      </p>
      <Link
        href={bookHref}
        className="inline-flex h-10 items-center justify-center rounded-button border-[1.5px] border-accent px-4 text-sm font-extrabold text-accent transition-colors duration-150 hover:bg-accent/5"
      >
        + Book this time
      </Link>
    </div>
  );
}

function DayStrip({
  stripDates,
  date,
  stripInfoByDate,
}: {
  stripDates: string[];
  date: string;
  stripInfoByDate: Map<string, { count: number; isOff: boolean }>;
}) {
  // Extra top padding avoids the weekday labels getting clipped by the
  // wave-divider overlap on desktop (the schedule page pulls the content
  // wrapper up by the hero wave's height).
  return (
    <div className="flex gap-2 pt-1">
      {stripDates.map((stripDate) => {
        const isSelected = stripDate === date;
        const info = stripInfoByDate.get(stripDate) ?? { count: 0, isOff: false };
        const [weekday, dayNum] = parseStripLabel(stripDate);
        const subLabel = info.count > 0
          ? info.count === 1
            ? "1 lesson"
            : `${info.count} lessons`
          : info.isOff
            ? "Off"
            : "None";
        return (
          <Link
            key={stripDate}
            href={`?view=day&date=${stripDate}`}
            aria-current={isSelected ? "date" : undefined}
            className={`flex flex-1 flex-col items-center gap-1 rounded-[14px] px-2 py-3 text-center transition-colors duration-150 ${
              isSelected
                ? "bg-section text-text-on-section"
                : info.count > 0
                  ? "border-[1.5px] border-accent text-heading hover:bg-accent/5"
                  : "border border-border text-heading hover:bg-surface-soft"
            }`}
          >
            <span
              className={`text-xs font-extrabold ${isSelected ? "text-text-secondary-on-section" : "text-text-secondary"}`}
            >
              {weekday}
            </span>
            <span
              className={`text-xl leading-tight ${isSelected ? "text-text-on-section" : "text-heading"}`}
              style={{ fontFamily: "var(--font-heading)" }}
            >
              {dayNum}
            </span>
            <span
              className={`text-[11px] font-bold ${
                isSelected
                  ? "text-text-secondary-on-section"
                  : info.count > 0
                    ? "text-accent"
                    : "text-text-secondary/60"
              }`}
            >
              {subLabel}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

// Monday-of-date arithmetic re-stated locally so the day strip anchors on
// the LA calendar week without reaching into a shared helper that could
// move. Returns 0 for Monday, 6 for Sunday.
function dayOffsetFromMonday(dateStr: string): number {
  const dow = new Date(`${dateStr}T12:00:00Z`).getUTCDay();
  return dow === 0 ? 6 : dow - 1;
}

function parseStripLabel(dateStr: string): [string, number] {
  const [year, month, day] = dateStr.split("-").map(Number) as [number, number, number];
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
  }).format(new Date(Date.UTC(year, month - 1, day)));
  return [weekday.toUpperCase(), day];
}

function formatDayHeading(date: string, today: string): string {
  if (date === today) return "Today";
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function buildShowCanceledHref(date: string, showCanceled: boolean): string {
  const params = new URLSearchParams({
    view: "day",
    date,
    ...(showCanceled ? { canceled: "1" } : {}),
  });
  return `?${params.toString()}`;
}

type TimelineRow =
  | { type: "lesson"; item: CoachScheduleLessonItem; sortKey: number }
  | { type: "open"; block: OpenBlock; sortKey: number };

function buildTimeline(
  lessons: CoachScheduleLessonItem[],
  openBlocks: OpenBlock[],
  date: string,
): TimelineRow[] {
  const rows: TimelineRow[] = [];
  for (const item of lessons) {
    const minutes = isoToLaMinutes(item.lesson.startsAt);
    rows.push({ type: "lesson", item, sortKey: minutes });
  }
  for (const block of openBlocks) {
    rows.push({ type: "open", block, sortKey: block.startMinutes });
  }
  rows.sort((a, b) => a.sortKey - b.sortKey);
  // date is only used to disambiguate LA-minutes computation if needed;
  // the helper already handles DST so no per-row adjustment is required.
  void date;
  return rows;
}

function isoToLaMinutes(iso: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(iso));
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return (h === 24 ? 0 : h) * 60 + m;
}

void shortDayLabel; // keeps the import in use even if not directly referenced.
