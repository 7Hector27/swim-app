import Link from "next/link";
import type { CoachScheduleLessonItem, CoachWeekScheduleDay } from "@swim-app/shared";
import CoachWeekLessonCard from "@/components/CoachWeekLessonCard";
import {
  bookedMinutes,
  computeOpenBlocks,
  formatDuration,
  formatMinutesAsTime,
  formatOpenRange,
  hhmmToMinutes,
  laIsoForMinute,
  teachingMinutes,
  type OpenBlock,
} from "./helpers";

interface Props {
  weekDays: CoachWeekScheduleDay[];
  today: string;
  showCanceled: boolean;
}

// Pixel scale for the week-view time grid. 84px per hour matches the mock
// (6 hr block = 504px). Changing this is a visual choice; the layout math
// and open-block/lesson positioning all read PX_PER_MINUTE.
const PX_PER_MINUTE = 84 / 60;

// Minutes-from-midnight bounds of the grid. 2 PM through 8 PM covers the
// coach's typical day; bumps up or down if the teaching window is wider.
const DEFAULT_GRID_START = 14 * 60;
const DEFAULT_GRID_END = 20 * 60;

export default function WeekView({ weekDays, today, showCanceled }: Props) {
  const { gridStart, gridEnd } = resolveGridRange(weekDays, showCanceled);
  const gridHeightPx = (gridEnd - gridStart) * PX_PER_MINUTE;
  const hourLabels = Array.from(
    { length: Math.floor((gridEnd - gridStart) / 60) + 1 },
    (_, index) => gridStart + index * 60,
  );
  const legendState = computeLegendState(weekDays, showCanceled);

  return (
    <>
      {/* Desktop grid */}
      <div className="hidden tablet:block">
        {/* The outer card draws its own rounded border; the inner grid is
            overflow-visible so the last hour label ("8 PM") and the top
            of the column header labels ("MON 28") aren't clipped by the
            rounded corners. */}
        <div className="rounded-card border border-border bg-surface-raised">
          <div className="grid" style={{ gridTemplateColumns: "60px repeat(7, 1fr)" }}>
            <div className="border-b border-border" style={{ height: 80 }} />
            {weekDays.map((day) => (
              <DayColumnHeader key={`head-${day.date}`} day={day} today={today} />
            ))}

            <TimeAxis gridStart={gridStart} hourLabels={hourLabels} gridHeightPx={gridHeightPx} />
            {weekDays.map((day) => (
              <DayColumn
                key={`col-${day.date}`}
                day={day}
                gridStart={gridStart}
                gridHeightPx={gridHeightPx}
                hourLabels={hourLabels}
                showCanceled={showCanceled}
              />
            ))}
          </div>
        </div>
        <Legend state={legendState} />
      </div>

      {/* Phone agenda */}
      <div className="tablet:hidden flex flex-col gap-3">
        {weekDays.map((day) => (
          <DayAgenda
            key={`phone-${day.date}`}
            day={day}
            today={today}
            showCanceled={showCanceled}
          />
        ))}
      </div>
    </>
  );
}

function DayColumnHeader({
  day,
  today,
}: {
  day: CoachWeekScheduleDay;
  today: string;
}) {
  const isToday = day.date === today;
  const booked = bookedMinutes(day.items.map((item) => item.lesson));
  const teaching = teachingMinutes(day.teachingWindows);
  const hasHours = teaching > 0;
  const barWidth = hasHours ? Math.min(100, (booked / teaching) * 100) : 0;
  const weekday = weekdayShort(day.date);
  const dayNum = Number(day.date.slice(8, 10));
  // A day off with a lesson still booked (the coach held an off-hours
  // session) reads as "0.5 hrs · Off" instead of the raw "Off" — the
  // booked count is the honest truth even when the window is empty.
  const subLabel = hasHours
    ? `${formatDuration(booked)} of ${formatDuration(teaching)}`
    : booked > 0
      ? `${formatDuration(booked)} · Off`
      : "Off";
  return (
    <div
      className={`border-l border-border text-center ${isToday ? "bg-accent/5" : ""}`}
    >
      <div className="px-2 pt-3 pb-2.5">
        <div className={`text-xs font-extrabold tracking-wide ${isToday ? "text-accent" : "text-text-secondary"}`}>
          {weekday}{" "}
          <span style={{ fontFamily: "var(--font-heading)" }} className="text-base">
            {dayNum}
          </span>
        </div>
        <div className="mt-0.5 text-xs text-text-secondary">{subLabel}</div>
        {hasHours && (
          <div className="mx-auto mt-1.5 h-1 w-[70%] overflow-hidden rounded-full bg-surface-soft">
            <div className="h-full bg-accent" style={{ width: `${barWidth}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}

function TimeAxis({
  gridStart,
  hourLabels,
  gridHeightPx,
}: {
  gridStart: number;
  hourLabels: number[];
  gridHeightPx: number;
}) {
  // The last hour label (gridEnd) lives at exactly gridHeightPx-from-top;
  // shifting it up by its own text height keeps the glyphs inside the
  // rounded card. The first label sits just below the top edge for the
  // same reason.
  const labelHeight = 14;
  return (
    <div className="relative" style={{ height: gridHeightPx }}>
      {hourLabels.map((minutes) => {
        const nominal = (minutes - gridStart) * PX_PER_MINUTE - 8;
        const top = Math.max(2, Math.min(nominal, gridHeightPx - labelHeight));
        return (
          <div
            key={minutes}
            className="absolute right-2 text-[11px] font-bold text-text-secondary"
            style={{ top }}
          >
            {formatMinutesAsTime(minutes).replace(":00", "")}
          </div>
        );
      })}
    </div>
  );
}

function DayColumn({
  day,
  gridStart,
  gridHeightPx,
  hourLabels,
  showCanceled,
}: {
  day: CoachWeekScheduleDay;
  gridStart: number;
  gridHeightPx: number;
  hourLabels: number[];
  showCanceled: boolean;
}) {
  const lessons = day.items.filter((item) => {
    if (showCanceled) return true;
    const status = item.lesson.status;
    return status !== "canceled" && status !== "declined";
  });

  const openBlocks = computeOpenBlocks(
    day.teachingWindows,
    day.items.map((item) => ({
      startsAt: item.lesson.startsAt,
      durationMinutes: item.lesson.durationMinutes,
      status: item.lesson.status,
    })),
  );

  // Teaching-window bounds within the grid for background shading.
  const availableRanges = day.teachingWindows.map((window) => ({
    start: Math.max(gridStart, hhmmToMinutes(window.start)),
    end: Math.min(gridStart + gridHeightPx / PX_PER_MINUTE, hhmmToMinutes(window.end)),
  }));

  return (
    <div
      className="relative border-l border-border"
      style={{ background: "var(--color-surface-soft)", height: gridHeightPx }}
    >
      {/* Hour divider lines */}
      {hourLabels.map((minutes) => (
        <div
          key={minutes}
          className="absolute inset-x-0 border-t border-border"
          style={{ top: (minutes - gridStart) * PX_PER_MINUTE }}
        />
      ))}

      {/* Teaching window background — paint over the shaded "unavailable"
          surface so empty time inside the window shows as the card color.
          A day off has no available ranges, so the whole column stays
          shaded — the shading alone communicates "not available", no
          text overlay needed. */}
      {availableRanges.map((range, index) => (
        <div
          key={`avail-${index}`}
          className="absolute inset-x-1 rounded-[10px] border border-border bg-surface-raised"
          style={{
            top: (range.start - gridStart) * PX_PER_MINUTE,
            height: Math.max(0, (range.end - range.start) * PX_PER_MINUTE),
          }}
        />
      ))}

      {/* Open blocks */}
      {openBlocks.map((block) => (
        <OpenBlockTile
          key={`open-${day.date}-${block.startMinutes}`}
          block={block}
          gridStart={gridStart}
          date={day.date}
        />
      ))}

      {/* Lesson cards */}
      {lessons.map((item) => (
        <WeekLessonTile
          key={item.lesson.id}
          item={item}
          gridStart={gridStart}
        />
      ))}
    </div>
  );
}

function OpenBlockTile({
  block,
  gridStart,
  date,
}: {
  block: OpenBlock;
  gridStart: number;
  date: string;
}) {
  const top = (block.startMinutes - gridStart) * PX_PER_MINUTE + 4;
  const height = (block.endMinutes - block.startMinutes) * PX_PER_MINUTE - 8;
  const startIso = laIsoForMinute(date, block.startMinutes);
  return (
    <Link
      href={`/coach/book?date=${date}&start=${encodeURIComponent(startIso)}`}
      className="absolute inset-x-2 flex items-center justify-center rounded-lg border-[1.5px] border-dashed text-xs font-extrabold text-accent transition-colors duration-150 hover:bg-accent/5"
      style={{
        top,
        height: Math.max(0, height),
        borderColor: "color-mix(in srgb, var(--color-accent) 35%, var(--color-border))",
      }}
    >
      + Open {formatOpenRange(block.startMinutes, block.endMinutes)}
    </Link>
  );
}

function WeekLessonTile({
  item,
  gridStart,
}: {
  item: CoachScheduleLessonItem;
  gridStart: number;
}) {
  const startMinutes = isoToLaMinutes(item.lesson.startsAt);
  const topPx = (startMinutes - gridStart) * PX_PER_MINUTE;
  const heightPx = item.lesson.durationMinutes * PX_PER_MINUTE;
  return <CoachWeekLessonCard item={item} topPx={topPx} heightPx={heightPx} />;
}

function DayAgenda({
  day,
  today,
  showCanceled,
}: {
  day: CoachWeekScheduleDay;
  today: string;
  showCanceled: boolean;
}) {
  const isToday = day.date === today;
  const lessons = day.items.filter((item) => {
    if (showCanceled) return true;
    const status = item.lesson.status;
    return status !== "canceled" && status !== "declined";
  });
  const openBlocks = computeOpenBlocks(
    day.teachingWindows,
    day.items.map((item) => ({
      startsAt: item.lesson.startsAt,
      durationMinutes: item.lesson.durationMinutes,
      status: item.lesson.status,
    })),
  );
  const isOff = day.teachingWindows.length === 0;
  const booked = bookedMinutes(day.items.map((item) => item.lesson));
  const teaching = teachingMinutes(day.teachingWindows);
  const subLabel = isOff
    ? booked > 0
      ? `${formatDuration(booked)} booked · Day off`
      : "Day off"
    : `${formatDuration(booked)} of ${formatDuration(teaching)} booked`;

  // Agenda rows chronological: interleave lessons and open blocks.
  type Row =
    | { type: "lesson"; item: CoachScheduleLessonItem; sortKey: number }
    | { type: "open"; block: OpenBlock; sortKey: number };
  const rows: Row[] = [];
  for (const item of lessons) {
    rows.push({ type: "lesson", item, sortKey: isoToLaMinutes(item.lesson.startsAt) });
  }
  for (const block of openBlocks) {
    rows.push({ type: "open", block, sortKey: block.startMinutes });
  }
  rows.sort((a, b) => a.sortKey - b.sortKey);

  // Only paint the "nothing happening" placeholder when the day is off
  // AND has no lessons; an off day with a lesson still renders the
  // lesson tile normally.
  const showEmptyPlaceholder = isOff && rows.length === 0;

  return (
    <section aria-labelledby={`agenda-${day.date}`}>
      <header className="mb-2 flex items-center justify-between">
        <Link
          id={`agenda-${day.date}`}
          href={`?view=day&date=${day.date}`}
          className={`text-xs font-extrabold uppercase tracking-wide ${isToday ? "text-accent" : "text-text-secondary"}`}
        >
          {longDayHeader(day.date)}{isToday ? " · TODAY" : ""}
        </Link>
        <span className="text-xs text-text-secondary">{subLabel}</span>
      </header>
      <div className="flex flex-col gap-2">
        {showEmptyPlaceholder && (
          <p className="rounded-card bg-surface-soft px-3 py-2.5 text-sm text-text-secondary/60">
            Day off
          </p>
        )}
        {rows.map((row) =>
          row.type === "lesson" ? (
            <AgendaLesson key={`lesson-${row.item.lesson.id}`} item={row.item} />
          ) : (
            <AgendaOpen
              key={`open-${day.date}-${row.block.startMinutes}`}
              block={row.block}
              date={day.date}
            />
          ),
        )}
      </div>
    </section>
  );
}

function AgendaLesson({ item }: { item: CoachScheduleLessonItem }) {
  const isPending = item.lesson.status === "pending";
  const isAnonymized = item.lesson.anonymizedAt != null;
  const isCanceled =
    item.lesson.status === "canceled" || item.lesson.status === "declined";
  const names = isAnonymized
    ? "Deleted family"
    : item.lesson.swimmers.map((swimmer) => swimmer.firstName).join(" & ") ||
      "No swimmers";
  const timeLabel = formatAgendaTime(item.lesson.startsAt, item.lesson.durationMinutes);
  const frameClass = isPending
    ? "border-[1.5px] border-dashed border-pending-border bg-pending-soft shadow-[inset_3px_0_0_var(--color-pending-border)]"
    : isCanceled
      ? "border border-border bg-surface-raised opacity-70"
      : "border border-border bg-surface-raised shadow-[inset_3px_0_0_var(--color-accent)]";
  return (
    <Link
      href={`/coach/lessons/${item.lesson.id}`}
      className={`block rounded-card px-3 py-2.5 ${frameClass}`}
    >
      <p className="text-xs font-extrabold text-heading">{timeLabel}</p>
      <p className={`text-sm font-bold ${isCanceled ? "line-through text-text-secondary" : "text-heading"}`}>
        {names}
      </p>
      <p className="text-xs text-text-secondary">{item.locationName}</p>
      {isPending && (
        <span className="mt-1 inline-flex items-center rounded-full bg-pending-soft px-2 py-0.5 text-xs font-extrabold text-pending-text">
          Needs approval
        </span>
      )}
    </Link>
  );
}

function AgendaOpen({ block, date }: { block: OpenBlock; date: string }) {
  const startIso = laIsoForMinute(date, block.startMinutes);
  return (
    <div className="flex items-center justify-between rounded-card border-[1.5px] border-dashed border-border px-3 py-2.5 text-sm">
      <span className="text-text-secondary">
        <strong className="text-heading">Open</strong>{" "}
        {formatOpenRange(block.startMinutes, block.endMinutes)}
      </span>
      <Link
        href={`/coach/book?date=${date}&start=${encodeURIComponent(startIso)}`}
        className="text-sm font-extrabold text-accent"
      >
        + Book
      </Link>
    </div>
  );
}

function Legend({ state }: { state: LegendState }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-text-secondary">
      <LegendItem
        swatchClass="bg-surface-raised"
        swatchStyle={{ boxShadow: "inset 3px 0 0 var(--color-accent)" }}
        label="Lesson"
      />
      {state.showRequest && (
        <LegendItem
          swatchClass=""
          swatchStyle={{ border: "1.5px dashed var(--color-pending-border)" }}
          label="Request"
        />
      )}
      {state.showOpenTime && (
        <LegendItem
          swatchClass=""
          swatchStyle={{
            border:
              "1.5px dashed color-mix(in srgb, var(--color-accent) 35%, var(--color-border))",
          }}
          label="Open time"
        />
      )}
    </div>
  );
}

function LegendItem({
  swatchClass,
  swatchStyle,
  label,
}: {
  swatchClass: string;
  swatchStyle?: React.CSSProperties;
  label: string;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className={`inline-block h-3.5 w-3.5 rounded ${swatchClass}`}
        style={swatchStyle}
      />
      {label}
    </span>
  );
}

// Decide the vertical range of the grid. Expands if any day's teaching
// window or scheduled lesson (even one outside teaching hours — a day the
// coach held a session on his day off, for example) extends past the
// default 2 PM–8 PM frame.
function resolveGridRange(
  weekDays: CoachWeekScheduleDay[],
  showCanceled: boolean,
): { gridStart: number; gridEnd: number } {
  let start = DEFAULT_GRID_START;
  let end = DEFAULT_GRID_END;
  for (const day of weekDays) {
    for (const window of day.teachingWindows) {
      start = Math.min(start, hhmmToMinutes(window.start));
      end = Math.max(end, hhmmToMinutes(window.end));
    }
    for (const item of day.items) {
      if (
        !showCanceled &&
        (item.lesson.status === "canceled" || item.lesson.status === "declined")
      ) {
        continue;
      }
      const startMinutes = isoToLaMinutes(item.lesson.startsAt);
      const endMinutes = startMinutes + item.lesson.durationMinutes;
      start = Math.min(start, startMinutes);
      end = Math.max(end, endMinutes);
    }
  }
  // Snap outward to the nearest hour so the hour-label axis stays clean.
  start = Math.floor(start / 60) * 60;
  end = Math.ceil(end / 60) * 60;
  return { gridStart: start, gridEnd: end };
}

// Which legend swatches to render. We only list what's actually on the
// week's grid: Lesson is always there (the grid exists for lessons);
// Request appears when any day has a pending booking; Open time appears
// when any day has an open block.
interface LegendState {
  showRequest: boolean;
  showOpenTime: boolean;
}

function computeLegendState(
  weekDays: CoachWeekScheduleDay[],
  showCanceled: boolean,
): LegendState {
  let showRequest = false;
  let showOpenTime = false;
  for (const day of weekDays) {
    if (!showRequest && day.items.some((item) => item.lesson.status === "pending")) {
      showRequest = true;
    }
    if (!showOpenTime) {
      const openBlocks = computeOpenBlocks(
        day.teachingWindows,
        day.items.map((item) => ({
          startsAt: item.lesson.startsAt,
          durationMinutes: item.lesson.durationMinutes,
          status: item.lesson.status,
        })),
      );
      if (openBlocks.length > 0) showOpenTime = true;
    }
    if (showRequest && showOpenTime) break;
  }
  void showCanceled;
  return { showRequest, showOpenTime };
}

function weekdayShort(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
  })
    .format(new Date(Date.UTC(year, month - 1, day)))
    .toUpperCase();
}

function longDayHeader(dateStr: string): string {
  const [year, month, day] = dateStr.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  })
    .format(new Date(Date.UTC(year, month - 1, day)))
    .toUpperCase();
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

function formatAgendaTime(iso: string, durationMinutes: number): string {
  const startMinutes = isoToLaMinutes(iso);
  const endMinutes = startMinutes + durationMinutes;
  return formatOpenRange(startMinutes, endMinutes);
}
