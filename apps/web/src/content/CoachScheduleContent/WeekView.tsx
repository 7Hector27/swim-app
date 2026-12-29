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

// Pixel scale: 84 px per hour = 1.4 px/min. 84 was chosen in the sched5
// mock so a 30-min lesson lands at ~40 px, a 60-min lesson at ~82 px.
const PX_PER_MINUTE = 84 / 60;

// Default 2 PM – 8 PM grid. The range stretches outward to cover any
// teaching window or lesson that lies outside the default frame.
const DEFAULT_GRID_START = 14 * 60;
const DEFAULT_GRID_END = 20 * 60;

// Fixed column header height. Uniform regardless of label length so every
// column lines up — the time-axis spacer picks up the same height.
const HEADER_ROW_HEIGHT = 69;

export default function WeekView({ weekDays, today, showCanceled }: Props) {
  const { gridStart, gridEnd } = resolveGridRange(weekDays, showCanceled);
  const gridHeightPx = (gridEnd - gridStart) * PX_PER_MINUTE;
  // Ticks and labels for the time axis + grid lines.
  const hourMarks = buildHourMarks(gridStart, gridEnd);
  const legendState = computeLegendState(weekDays, showCanceled);

  return (
    <>
      {/* Desktop grid */}
      <div className="hidden tablet:block">
        <div className="rounded-card border border-border bg-surface-raised">
          <div className="grid" style={{ gridTemplateColumns: "60px repeat(7, 1fr)" }}>
            {/* Row 1: time-axis spacer + column headers, all at HEADER_ROW_HEIGHT */}
            <div
              className="border-b border-border"
              style={{ height: HEADER_ROW_HEIGHT }}
            />
            {weekDays.map((day) => (
              <DayColumnHeader key={`head-${day.date}`} day={day} today={today} />
            ))}

            {/* Row 2: time axis + day columns */}
            <TimeAxis
              gridStart={gridStart}
              gridHeightPx={gridHeightPx}
              hourMarks={hourMarks}
            />
            {weekDays.map((day) => (
              <DayColumn
                key={`col-${day.date}`}
                day={day}
                gridStart={gridStart}
                gridHeightPx={gridHeightPx}
                hourMarks={hourMarks}
                showCanceled={showCanceled}
              />
            ))}
          </div>
        </div>
        <Legend state={legendState} />
      </div>

      {/* Phone agenda — unchanged. */}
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

// ── Column header ───────────────────────────────────────────────────────────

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

  // Sub-label rules per sched5 mock:
  //   teaching present + nothing booked → "<open> open"
  //   teaching present + booked → "<booked> booked"
  //   no teaching + off-hours booking → "<booked> booked · Off"
  //   no teaching + nothing booked → "Off"
  const subLabel = hasHours
    ? booked === 0
      ? `${formatDuration(teaching)} open`
      : `${formatDuration(booked)} booked`
    : booked > 0
      ? `${formatDuration(booked)} booked · Off`
      : "Off";

  return (
    <div
      data-testid="week-column-header"
      className={`box-border flex flex-col items-center border-b border-l border-border px-1.5 pt-2.5 text-center ${isToday ? "bg-accent/5" : ""}`}
      style={{ height: HEADER_ROW_HEIGHT }}
    >
      <div
        className={`text-xs font-extrabold tracking-wide ${isToday ? "text-accent" : "text-text-secondary"}`}
      >
        {weekday}{" "}
        <span style={{ fontFamily: "var(--font-heading)" }} className="text-base">
          {dayNum}
        </span>
      </div>
      <div className="mt-0.5 truncate text-xs text-text-secondary">{subLabel}</div>
      {/* Reserve the bar row's vertical space even when hasHours is false so
          all columns line up. */}
      {hasHours ? (
        <div className="mx-auto mt-1.5 h-1 w-[70%] overflow-hidden rounded-full bg-surface-soft">
          <div className="h-full bg-accent" style={{ width: `${barWidth}%` }} />
        </div>
      ) : (
        <div className="mx-auto mt-1.5 h-1 w-[70%]" aria-hidden="true" />
      )}
    </div>
  );
}

// ── Time axis ───────────────────────────────────────────────────────────────

interface HourMark {
  minutes: number;
  kind: "hour" | "half" | "quarter";
}

function buildHourMarks(gridStart: number, gridEnd: number): HourMark[] {
  const marks: HourMark[] = [];
  for (let t = gridStart; t <= gridEnd; t += 15) {
    const offset = t % 60;
    if (offset === 0) marks.push({ minutes: t, kind: "hour" });
    else if (offset === 30) marks.push({ minutes: t, kind: "half" });
    else marks.push({ minutes: t, kind: "quarter" });
  }
  return marks;
}

function TimeAxis({
  gridStart,
  gridHeightPx,
  hourMarks,
}: {
  gridStart: number;
  gridHeightPx: number;
  hourMarks: HourMark[];
}) {
  const labelHalfHeight = 7;
  return (
    <div className="relative" style={{ height: gridHeightPx }}>
      {hourMarks.map((mark) => {
        const top = (mark.minutes - gridStart) * PX_PER_MINUTE;
        if (mark.kind === "hour") {
          const labelTop = Math.max(0, Math.min(top - labelHalfHeight, gridHeightPx - 14));
          return (
            <div key={`axis-${mark.minutes}`}>
              {/* Tick: 8 px into the column area */}
              <div
                className="absolute right-0 border-t border-border"
                style={{ top, width: 8 }}
              />
              <div
                className="absolute right-3.5 text-[11px] font-extrabold tabular-nums text-heading"
                style={{ top: labelTop }}
              >
                {formatHourLabel(mark.minutes)}
              </div>
            </div>
          );
        }
        if (mark.kind === "half") {
          const labelTop = Math.max(0, Math.min(top - labelHalfHeight, gridHeightPx - 14));
          return (
            <div key={`axis-${mark.minutes}`}>
              <div
                className="absolute right-0 border-t border-border"
                style={{ top, width: 6 }}
              />
              <div
                className="absolute right-3.5 text-[10px] font-semibold tabular-nums text-text-secondary"
                style={{ top: labelTop }}
              >
                {formatHalfHourLabel(mark.minutes)}
              </div>
            </div>
          );
        }
        // quarter — tick only, no label
        return (
          <div
            key={`axis-${mark.minutes}`}
            className="absolute right-0"
            style={{
              top,
              width: 4,
              borderTop: "1px solid color-mix(in srgb, var(--color-border) 70%, transparent)",
            }}
          />
        );
      })}
    </div>
  );
}

function formatHourLabel(minutes: number): string {
  const hour24 = Math.floor(minutes / 60);
  const period = hour24 >= 12 && hour24 < 24 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12} ${period}`;
}

function formatHalfHourLabel(minutes: number): string {
  const hour24 = Math.floor(minutes / 60);
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:30`;
}

// ── Day column ──────────────────────────────────────────────────────────────

function DayColumn({
  day,
  gridStart,
  gridHeightPx,
  hourMarks,
  showCanceled,
}: {
  day: CoachWeekScheduleDay;
  gridStart: number;
  gridHeightPx: number;
  hourMarks: HourMark[];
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

  const availableRanges = day.teachingWindows
    .map((window) => ({
      start: Math.max(gridStart, hhmmToMinutes(window.start)),
      end: Math.min(gridStart + gridHeightPx / PX_PER_MINUTE, hhmmToMinutes(window.end)),
    }))
    .filter((range) => range.end > range.start);

  // Stacking order (bottom → top):
  //   • Diagonal stripe column background
  //   • Teaching window overlay (opaque card surface, hides stripes)
  //   • Grid lines (solid hours, dashed half-hours)
  //   • Open-block tap targets with "+ Open" label
  //   • Lesson tiles
  return (
    <div
      className="relative border-l border-border"
      style={{
        height: gridHeightPx,
        backgroundImage:
          "repeating-linear-gradient(135deg, var(--color-surface-soft) 0 6px, color-mix(in srgb, var(--color-border) 45%, var(--color-surface-soft)) 6px 7px)",
      }}
    >
      {availableRanges.map((range, index) => (
        <div
          key={`avail-${index}`}
          aria-hidden="true"
          className="absolute inset-x-0 bg-surface-raised"
          style={{
            top: (range.start - gridStart) * PX_PER_MINUTE,
            height: Math.max(0, (range.end - range.start) * PX_PER_MINUTE),
            zIndex: 0,
          }}
        />
      ))}

      {/* Grid lines — relative z-index 1 so they paint over both the stripe
          column and the teaching overlay but stay under lesson tiles. */}
      {hourMarks.map((mark) => {
        if (mark.kind === "quarter") return null;
        const top = (mark.minutes - gridStart) * PX_PER_MINUTE;
        const isHour = mark.kind === "hour";
        return (
          <div
            key={`grid-${mark.minutes}`}
            className="absolute inset-x-0"
            style={{
              top,
              zIndex: 1,
              borderTop: isHour
                ? "1px solid var(--color-border)"
                : "1px dashed color-mix(in srgb, var(--color-border) 60%, transparent)",
            }}
          />
        );
      })}

      {/* Open blocks: text-only label top-left, whole gap is a book link. */}
      {openBlocks.map((block) => (
        <OpenBlockTile
          key={`open-${day.date}-${block.startMinutes}`}
          block={block}
          gridStart={gridStart}
          date={day.date}
        />
      ))}

      {/* Lesson tiles sit above the grid lines. */}
      {lessons.map((item) => (
        <WeekLessonTile key={item.lesson.id} item={item} gridStart={gridStart} />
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
  const top = (block.startMinutes - gridStart) * PX_PER_MINUTE;
  const height = (block.endMinutes - block.startMinutes) * PX_PER_MINUTE;
  const startIso = laIsoForMinute(date, block.startMinutes);
  // `computeOpenBlocks` already filters gaps under 60 min; defense in depth.
  if (block.endMinutes - block.startMinutes < 60) return null;
  return (
    <Link
      href={`/coach/book?date=${date}&start=${encodeURIComponent(startIso)}`}
      data-testid="week-open-label"
      aria-label={`Open ${formatOpenRange(block.startMinutes, block.endMinutes)}. Book this time.`}
      className="absolute inset-x-0 block px-2 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      style={{ top, height: Math.max(0, height), zIndex: 2 }}
    >
      <div className="text-[11px] font-extrabold text-accent">+ Open</div>
      <div className="text-[11px] text-text-secondary">
        {formatOpenRange(block.startMinutes, block.endMinutes)}
      </div>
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
  return (
    <div className="absolute inset-x-0" style={{ top: 0, zIndex: 3 }}>
      <CoachWeekLessonCard item={item} topPx={topPx} heightPx={heightPx} />
    </div>
  );
}

// ── Phone agenda (unchanged behavior) ───────────────────────────────────────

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

// ── Legend ──────────────────────────────────────────────────────────────────

interface LegendState {
  showLesson: boolean;
  showRequest: boolean;
  showOpen: boolean;
}

function computeLegendState(
  weekDays: CoachWeekScheduleDay[],
  showCanceled: boolean,
): LegendState {
  let showLesson = false;
  let showRequest = false;
  let showOpen = false;
  for (const day of weekDays) {
    if (!showLesson) {
      showLesson = day.items.some((item) => {
        const status = item.lesson.status;
        if (status === "pending") return false;
        if (!showCanceled && (status === "canceled" || status === "declined")) {
          return false;
        }
        return true;
      });
    }
    if (!showRequest) {
      showRequest = day.items.some((item) => item.lesson.status === "pending");
    }
    if (!showOpen) {
      const openBlocks = computeOpenBlocks(
        day.teachingWindows,
        day.items.map((item) => ({
          startsAt: item.lesson.startsAt,
          durationMinutes: item.lesson.durationMinutes,
          status: item.lesson.status,
        })),
      );
      if (openBlocks.length > 0) showOpen = true;
    }
    if (showLesson && showRequest && showOpen) break;
  }
  return { showLesson, showRequest, showOpen };
}

function Legend({ state }: { state: LegendState }) {
  if (!state.showLesson && !state.showRequest && !state.showOpen) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-text-secondary">
      {state.showLesson && (
        <LegendSwatch
          label="Lesson"
          style={{
            background:
              "color-mix(in srgb, var(--color-accent) 24%, var(--color-surface-raised))",
            borderLeft: "3px solid var(--color-accent)",
          }}
        />
      )}
      {state.showRequest && (
        <LegendSwatch
          label="Request"
          style={{
            background:
              "color-mix(in srgb, var(--color-pending-border) 20%, var(--color-surface-raised))",
            borderLeft: "3px solid var(--color-pending-border)",
          }}
        />
      )}
      {state.showOpen && (
        <LegendSwatch
          label="Open"
          style={{
            background: "var(--color-surface-raised)",
            border: "1px solid var(--color-border)",
          }}
        />
      )}
    </div>
  );
}

function LegendSwatch({
  label,
  style,
}: {
  label: string;
  style: React.CSSProperties;
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className="inline-block h-3.5 w-3.5 rounded-[3px]"
        style={style}
      />
      {label}
    </span>
  );
}

// ── Grid range + helpers ────────────────────────────────────────────────────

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
  start = Math.floor(start / 60) * 60;
  end = Math.ceil(end / 60) * 60;
  return { gridStart: start, gridEnd: end };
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

void formatMinutesAsTime;
