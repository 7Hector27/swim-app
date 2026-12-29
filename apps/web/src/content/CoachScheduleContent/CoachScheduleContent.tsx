import Link from "next/link";
import type {
  AvailabilityPreviewDay,
  CoachScheduleItem,
  CoachScheduleLessonItem,
  CoachWeekScheduleDay,
  TeachingWindow,
} from "@swim-app/shared";
import { fetchCoachSchedule, fetchCoachWeekSchedule } from "@/lib/api/lessons";
import { fetchAvailabilityPreview } from "@/lib/api/coachAvailability";
import { addDays, mondayOf } from "@/lib/calendarDate";
import CoachPageHeader from "@/components/CoachPageHeader";
import CoachLessonRow from "@/components/CoachLessonRow";
import CoachScheduleControls from "./CoachScheduleControls";
import DayView from "./DayView";
import WeekView from "./WeekView";
import {
  bookedMinutes,
  formatDuration,
  pickLessonItems,
  teachingMinutes,
} from "./helpers";

interface Props {
  accessToken: string;
  date: string;
  view: "day" | "week";
  today: string;
  showCanceled: boolean;
}

export default async function CoachScheduleContent({
  accessToken,
  date,
  view,
  today,
  showCanceled,
}: Props) {
  const weekMonday = view === "week" ? date : mondayOf(date);

  // Both views fetch the week schedule so the day view's 7-day strip can
  // show real per-day lesson counts (otherwise every strip tile reads
  // "None"). Week preview gives per-day teaching windows for both views.
  // Day-view skips the single-day schedule fetch when the day-strip's
  // week pull already covers the selected day.
  const [dayResult, weekResult, weekPreview] = await Promise.all([
    view === "day" ? fetchCoachSchedule(accessToken, date) : Promise.resolve(null),
    fetchCoachWeekSchedule(accessToken, weekMonday),
    fetchAvailabilityPreview(accessToken, weekMonday, 7),
  ]);

  if (view === "day" && dayResult !== null && !dayResult.ok) {
    throw new Error(`Failed to load schedule (${dayResult.reason})`);
  }
  if (!weekResult.ok) {
    throw new Error(`Failed to load schedule (${weekResult.reason})`);
  }

  const dayItems: CoachScheduleItem[] =
    dayResult !== null && dayResult.ok ? dayResult.data : [];
  const dayLessons: CoachScheduleLessonItem[] = pickLessonItems(dayItems);

  const weekDays: CoachWeekScheduleDay[] = weekResult.data.days;

  // Preview windows (post-overrides) are the source of truth the
  // Availability lane edits against; overlay them onto the week-schedule
  // response. When the preview fetch failed, fall back to whatever the
  // schedule endpoint reported.
  const previewByDate = new Map<string, AvailabilityPreviewDay>();
  if (weekPreview.ok) {
    for (const previewDay of weekPreview.data.days) {
      previewByDate.set(previewDay.date, previewDay);
    }
  }
  const weekDaysWithWindows = weekDays.map((day) => {
    const preview = previewByDate.get(day.date);
    return preview
      ? { ...day, teachingWindows: preview.windows }
      : day;
  });

  const dayTeachingWindows: TeachingWindow[] =
    weekDaysWithWindows.find((day) => day.date === date)?.teachingWindows ?? [];

  // Header meta. Day view counts the day's items; week view sums across
  // the whole range.
  const dayMeta = view === "day" ? buildDayMeta(dayLessons, dayTeachingWindows) : null;
  const weekMeta = view === "week" ? buildWeekMeta(weekDaysWithWindows) : null;

  const todayMonday = mondayOf(today);
  const prevDay = addDays(date, -1);
  const nextDay = addDays(date, 1);
  const prevWeekMonday = addDays(weekMonday, -7);
  const nextWeekMonday = addDays(weekMonday, 7);

  const eyebrow =
    view === "day" ? formatDayEyebrow(date, today) : formatWeekEyebrow(weekMonday);

  return (
    <div className="flex flex-col flex-1 bg-background">
      <CoachPageHeader
        eyebrow={eyebrow}
        title="Schedule"
        meta={view === "day" ? dayMeta : weekMeta}
        rightSlot={
          <HeaderActions
            view={view}
            date={date}
            weekMonday={weekMonday}
            today={today}
          />
        }
      />
      <main id="main-content" className="flex-1">
        <div className="relative z-[2] mx-auto max-w-content px-page -mt-14 pb-20 tablet:-mt-24 tablet:pb-32 desktop:-mt-28 flex flex-col gap-4">
          <CoachScheduleControls
            date={date}
            view={view}
            today={today}
            weekMonday={weekMonday}
            todayMonday={todayMonday}
            prevDay={prevDay}
            nextDay={nextDay}
            prevWeekMonday={prevWeekMonday}
            nextWeekMonday={nextWeekMonday}
            showCanceled={showCanceled}
          >
            {view === "day" ? (
              <DayView
                date={date}
                today={today}
                items={dayItems}
                teachingWindows={dayTeachingWindows}
                weekDays={weekDaysWithWindows}
                showCanceled={showCanceled}
              />
            ) : (
              <WeekView
                weekDays={weekDaysWithWindows}
                today={today}
                showCanceled={showCanceled}
              />
            )}
          </CoachScheduleControls>
        </div>
      </main>
    </div>
  );
}

// ── Header bits ──────────────────────────────────────────────────────────────

function HeaderActions({
  view,
  date,
  weekMonday,
  today,
}: {
  view: "day" | "week";
  date: string;
  weekMonday: string;
  today: string;
}) {
  const bulkAnchor =
    view === "day" ? date : today <= weekMonday ? weekMonday : today;
  return (
    <div className="flex flex-wrap gap-3 tablet:justify-end">
      <Link
        href="/coach/book"
        className="inline-flex items-center gap-2 h-12 px-5 rounded-button bg-accent-on-section text-section text-sm font-extrabold transition-opacity duration-150 motion-reduce:transition-none hover:opacity-90 active:scale-[0.97]"
      >
        <CalendarPlusIcon />
        Book lesson
      </Link>
      <Link
        href={`/coach/schedule/bulk-cancel?startDate=${bulkAnchor}&endDate=${bulkAnchor}`}
        className="inline-flex items-center h-12 px-5 rounded-button border-[1.5px] border-divider-section text-text-on-section text-sm font-bold transition-colors duration-150 motion-reduce:transition-none hover:border-text-on-section active:scale-[0.97]"
      >
        Cancel lessons
      </Link>
    </div>
  );
}

function CalendarPlusIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="3"
        y="5"
        width="18"
        height="16"
        rx="3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M3 10h18M8 3v4M16 3v4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

// ── Meta lines ──────────────────────────────────────────────────────────────

function buildDayMeta(
  lessons: CoachScheduleLessonItem[],
  teachingWindows: TeachingWindow[],
): React.ReactNode {
  const confirmedCount = lessons.filter((item) => item.lesson.status === "approved").length;
  const pendingCount = lessons.filter((item) => item.lesson.status === "pending").length;
  const canceledCount = lessons.filter(
    (item) => item.lesson.status === "canceled" || item.lesson.status === "declined",
  ).length;
  const lessonCountLabel =
    confirmedCount + pendingCount === 1
      ? "1 lesson"
      : `${confirmedCount + pendingCount} lessons`;
  const parts = [lessonCountLabel];
  if (pendingCount > 0) {
    parts.push(pendingCount === 1 ? "1 request" : `${pendingCount} requests`);
  }
  if (canceledCount > 0) {
    parts.push(canceledCount === 1 ? "1 canceled" : `${canceledCount} canceled`);
  }
  if (teachingWindows.length === 0) {
    parts.push("Day off");
  }
  return <MetaLine parts={parts} />;
}

function buildWeekMeta(weekDays: CoachWeekScheduleDay[]): React.ReactNode {
  let confirmed = 0;
  let pending = 0;
  let canceled = 0;
  let booked = 0;
  for (const day of weekDays) {
    for (const item of day.items) {
      if (item.lesson.status === "approved") {
        confirmed += 1;
        booked += item.lesson.durationMinutes;
      } else if (item.lesson.status === "pending") {
        pending += 1;
        booked += item.lesson.durationMinutes;
      } else if (item.lesson.status === "canceled" || item.lesson.status === "declined") {
        canceled += 1;
      }
    }
  }
  const totalTeachingMinutes = weekDays.reduce(
    (sum, day) => sum + teachingMinutes(day.teachingWindows),
    0,
  );
  const openMinutes = Math.max(0, totalTeachingMinutes - booked);
  const lessonTotal = confirmed + pending;
  const parts = [
    lessonTotal === 1 ? "1 lesson" : `${lessonTotal} lessons`,
    `${formatDuration(booked)} booked · ${formatDuration(openMinutes)} open`,
  ];
  if (pending > 0) {
    parts.push(pending === 1 ? "1 request" : `${pending} requests`);
  }
  if (canceled > 0) {
    parts.push(canceled === 1 ? "1 canceled" : `${canceled} canceled`);
  }
  return <MetaLine parts={parts} />;
}

function MetaLine({ parts }: { parts: string[] }) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-base text-text-secondary-on-section">
      {parts.map((part, index) => (
        <span key={part} className="inline-flex items-center gap-3">
          {index > 0 && (
            <span aria-hidden="true" className="text-text-secondary-on-section/60">
              ·
            </span>
          )}
          <span>{part}</span>
        </span>
      ))}
    </span>
  );
}

// Day eyebrow: "WEDNESDAY, DEC 30". Week eyebrow: "WEEK OF DEC 28".
function formatDayEyebrow(date: string, today: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const dateFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day)));
  const suffix = date === today ? " · TODAY" : "";
  return `${dateFmt.toUpperCase()}${suffix}`;
}

function formatWeekEyebrow(monday: string): string {
  const [year, month, day] = monday.split("-").map(Number) as [number, number, number];
  const label = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, day)));
  return `WEEK OF ${label.toUpperCase()}`;
}

// Re-export so consumers don't need to know the content folder layout.
export { bookedMinutes, teachingMinutes };
// Marker import for the day-view skeleton's CoachLessonRow — kept so IDE
// "find usages" lands on this file, not the barrel.
const _coachLessonRowRef = CoachLessonRow;
void _coachLessonRowRef;
