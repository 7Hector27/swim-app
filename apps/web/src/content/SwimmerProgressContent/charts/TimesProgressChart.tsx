"use client";

import { useId, useMemo, useState } from "react";
import type {
  Course,
  SwimStroke,
  TimesViewEventCard,
  TimesViewResponse,
  TimesViewSetSummary,
} from "@swim-app/shared";
import { formatMonthDay } from "@/lib/progressCharts";

// Course pills match the Times tab exactly so this chart feels like part
// of that surface. Labels stay short so the row stays on one line on
// phone-width.
const COURSE_PICK: Array<{ value: Course; label: string }> = [
  { value: "scy", label: "SCY" },
  { value: "scm", label: "SCM" },
  { value: "lcm", label: "LCM" },
];

const STROKE_SHORT: Record<SwimStroke, string> = {
  free: "Free",
  back: "Back",
  breast: "Breast",
  fly: "Fly",
  im: "IM",
};

interface TimesProgressChartProps {
  view: TimesViewResponse;
  swimmerFirstName: string;
}

// Returns the chart-worthy events for a course: only events that have at
// least one non-DQ point (the chart has nothing to show otherwise).
function chartableEvents(course: TimesViewResponse["courses"][number]): TimesViewEventCard[] {
  return course.events.filter((event) =>
    event.history.some((row) => !row.isDq && row.timeHundredths !== null),
  );
}

export default function TimesProgressChart({ view, swimmerFirstName }: TimesProgressChartProps) {
  const availableCourses = view.courses.map((block) => block.course);
  const [activeCourse, setActiveCourse] = useState<Course>(() =>
    availableCourses.includes(view.defaultCourse)
      ? view.defaultCourse
      : (availableCourses[0] ?? "scy"),
  );

  const activeBlock = view.courses.find((block) => block.course === activeCourse);
  const chartEvents = useMemo(
    () => (activeBlock ? chartableEvents(activeBlock) : []),
    [activeBlock],
  );

  const [activeEventKey, setActiveEventKey] = useState<string | null>(null);

  // Pick an event when the course changes, falling back to the first
  // chartable event. Using a derived + memoized selection avoids the
  // extra render pass an effect would cause here.
  const activeEvent = useMemo(() => {
    if (chartEvents.length === 0) return null;
    const match = chartEvents.find(
      (event) => `${event.eventDistance}|${event.eventStroke}` === activeEventKey,
    );
    return match ?? chartEvents[0] ?? null;
  }, [chartEvents, activeEventKey]);

  if (availableCourses.length === 0) {
    return (
      <p className="text-sm text-text-secondary">
        {`No meet times yet to chart for ${swimmerFirstName}.`}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Course toggle */}
      <div role="tablist" aria-label="Course" className="flex gap-2 flex-wrap">
        {COURSE_PICK.filter((option) => availableCourses.includes(option.value)).map((option) => {
          const isActive = option.value === activeCourse;
          return (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                setActiveCourse(option.value);
                setActiveEventKey(null);
              }}
              className={[
                "inline-flex items-center justify-center h-11 px-4 rounded-full font-semibold text-sm",
                "transition-transform duration-150 active:scale-[0.97]",
                "focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-focus-ring",
                isActive
                  ? "bg-accent text-on-accent border border-accent"
                  : "border border-border text-text bg-background",
              ].join(" ")}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {/* Event picker: pills on tablet+, dropdown on phone so the strip
          doesn't wrap past the fold when a swimmer has every event. */}
      {chartEvents.length === 0 ? (
        <p className="text-sm text-text-secondary">
          {`No meet times yet in this course for ${swimmerFirstName}.`}
        </p>
      ) : (
        <>
          <EventPicker
            events={chartEvents}
            activeEvent={activeEvent}
            onPick={(event) => setActiveEventKey(`${event.eventDistance}|${event.eventStroke}`)}
          />

          {activeEvent !== null && activeBlock && (
            <EventChart event={activeEvent} sets={activeBlock.sets} />
          )}
        </>
      )}
    </div>
  );
}

interface EventPickerProps {
  events: TimesViewEventCard[];
  activeEvent: TimesViewEventCard | null;
  onPick: (event: TimesViewEventCard) => void;
}

function EventPicker({ events, activeEvent, onPick }: EventPickerProps) {
  const activeKey = activeEvent
    ? `${activeEvent.eventDistance}|${activeEvent.eventStroke}`
    : "";
  return (
    <>
      <div className="hidden tablet:flex flex-wrap gap-2" role="tablist" aria-label="Event">
        {events.map((event) => {
          const key = `${event.eventDistance}|${event.eventStroke}`;
          const isActive = key === activeKey;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onPick(event)}
              className={[
                "inline-flex items-center justify-center h-10 px-3 rounded-full font-semibold text-xs",
                "transition-transform duration-150 active:scale-[0.97]",
                "focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-focus-ring",
                isActive
                  ? "bg-accent text-on-accent border border-accent"
                  : "border border-border text-text bg-background",
              ].join(" ")}
            >
              {event.eventDistance} {STROKE_SHORT[event.eventStroke] ?? event.eventStroke}
            </button>
          );
        })}
      </div>
      <label className="flex tablet:hidden flex-col gap-1 text-xs text-text-secondary">
        <span className="sr-only">Event</span>
        <select
          value={activeKey}
          onChange={(change) => {
            const next = events.find(
              (event) => `${event.eventDistance}|${event.eventStroke}` === change.target.value,
            );
            if (next) onPick(next);
          }}
          className="h-11 rounded-[var(--radius-button)] border border-border bg-background px-3 text-sm text-text"
        >
          {events.map((event) => {
            const key = `${event.eventDistance}|${event.eventStroke}`;
            return (
              <option key={key} value={key}>
                {event.eventDistance} {STROKE_SHORT[event.eventStroke] ?? event.eventStroke}
              </option>
            );
          })}
        </select>
      </label>
    </>
  );
}

interface EventChartProps {
  event: TimesViewEventCard;
  sets: TimesViewSetSummary[];
}

interface ChartCutLine {
  key: string;
  label: string;
  cutHundredths: number;
}

function EventChart({ event, sets }: EventChartProps) {
  // Hooks live at the top before any potential early return so they
  // run in the same order every render.
  const titleId = useId();
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  // Only non-DQ points land on the chart. DQ rows are referenced in the
  // Times tab's history but have no time to plot.
  const points = event.history
    .filter(
      (row): row is typeof row & { timeHundredths: number } =>
        !row.isDq && row.timeHundredths !== null,
    )
    .slice()
    .reverse(); // history is newest-first; we plot oldest → newest left-to-right

  // Running PB per swim so the chart highlights the moments the swimmer
  // set a fresh best. Walks oldest → newest.
  const pbFlags: boolean[] = [];
  {
    let best = Number.POSITIVE_INFINITY;
    for (const point of points) {
      if (point.timeHundredths < best) {
        best = point.timeHundredths;
        pbFlags.push(true);
      } else {
        pbFlags.push(false);
      }
    }
  }

  // Build the cut-line list across every applicable set, labelled so
  // "A 32.09" needs no set prefix and "ISL Champs 39.00" carries its
  // set name when it's not USA Swimming (levels set is implicit).
  const setNameById = new Map(sets.map((set) => [set.id, set.name]));
  const setKindById = new Map(sets.map((set) => [set.id, set.kind]));
  const chartLines: ChartCutLine[] = [];
  for (const chip of event.perSet) {
    if (!chip.hasCut) continue;
    const kind = setKindById.get(chip.setId);
    const setName = setNameById.get(chip.setId) ?? "";
    for (const line of chip.chartCutLines) {
      const label =
        kind === "levels"
          ? `${line.levelName} ${line.cutString}`
          : `${setName} ${line.cutString}`;
      chartLines.push({
        key: `${chip.setId}-${line.levelName}`,
        label,
        cutHundredths: line.cutHundredths,
      });
    }
  }

  // Y-axis range: tight around the data + cut lines so the chart doesn't
  // flatten when a swimmer is clustered near one cut. A bit of top/bottom
  // padding (5% of span) keeps dots off the edges.
  const allTimes = [
    ...points.map((point) => point.timeHundredths),
    ...chartLines.map((line) => line.cutHundredths),
  ];
  if (allTimes.length === 0) return null;
  const rawMin = Math.min(...allTimes);
  const rawMax = Math.max(...allTimes);
  const pad = Math.max(50, (rawMax - rawMin) * 0.1); // 50 hundredths = 0.5 s
  const yMin = rawMin - pad;
  const yMax = rawMax + pad;

  // X-axis: one slot per point, evenly spaced. Real dates are honored in
  // the tooltip label but not in the x-position (the mock does the same).
  // Axis labels show every point up to a cap so phone-width stays legible.
  const width = 480;
  const height = 240;
  const padLeft = 24;
  const padRight = 56;
  const padTop = 24;
  const padBottom = 40;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;

  // Faster times go higher — the Y axis is inverted so a smaller
  // timeHundredths maps to a larger y-pixel offset from the bottom.
  // (SVG y grows downward, so the formula effectively flips the axis.)
  const yFor = (hundredths: number): number => {
    const t = (hundredths - yMin) / (yMax - yMin);
    return padTop + t * plotHeight;
  };
  const xFor = (index: number): number => {
    if (points.length <= 1) return padLeft + plotWidth / 2;
    return padLeft + (index / (points.length - 1)) * plotWidth;
  };

  const linePath = points
    .map((point, index) => {
      const x = xFor(index);
      const y = yFor(point.timeHundredths);
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  // Which x-axis date labels to actually render: evenly spaced, capped so
  // labels don't collide below ~60px apart on phone.
  const maxLabels = Math.max(2, Math.floor(plotWidth / 60));
  const labelStride =
    points.length <= maxLabels ? 1 : Math.ceil(points.length / maxLabels);

  return (
    <div className="flex flex-col gap-3">
      <svg
        width="100%"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-labelledby={titleId}
        className="block"
        preserveAspectRatio="xMidYMid meet"
        style={{ touchAction: "manipulation" }}
      >
        <title id={titleId}>
          {`${event.eventDistance} ${STROKE_SHORT[event.eventStroke] ?? event.eventStroke} times chart`}
        </title>

        {/* Cut lines, dashed, labeled on the right edge. Fastest cut on
            top (smallest hundredths). */}
        {[...chartLines]
          .sort((a, b) => a.cutHundredths - b.cutHundredths)
          .map((line) => {
            const y = yFor(line.cutHundredths);
            return (
              <g key={line.key}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={padLeft + plotWidth}
                  y2={y}
                  stroke="var(--color-chart-grid, #7E99F0)"
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                  opacity={0.9}
                />
                <text
                  x={padLeft + plotWidth + 6}
                  y={y + 3}
                  fontSize={11}
                  fill="var(--color-text-secondary)"
                >
                  {line.label}
                </text>
              </g>
            );
          })}

        {/* Line through the time points — only when we have at least two
            points. Single-point event just shows the dot. */}
        {points.length >= 2 && (
          <path
            d={linePath}
            fill="none"
            stroke="var(--color-accent, #1F45F0)"
            strokeWidth={3}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* Points. PBs render as a filled accent dot; other swims as a
            smaller outlined marker. Each dot is a tap target. */}
        {points.map((point, index) => {
          const x = xFor(index);
          const y = yFor(point.timeHundredths);
          const isPb = pbFlags[index] ?? false;
          const isSelected = selectedIndex === index;
          return (
            <g key={point.swimId}>
              <circle
                cx={x}
                cy={y}
                r={isPb ? 7 : 5}
                fill={isPb ? "var(--color-accent, #1F45F0)" : "var(--color-background, #FFF)"}
                stroke="var(--color-accent, #1F45F0)"
                strokeWidth={isPb ? 2 : 2.5}
              />
              {/* Transparent hit target so taps land even if the dot is
                  small. */}
              <circle
                cx={x}
                cy={y}
                r={16}
                fill="transparent"
                onClick={() => setSelectedIndex(isSelected ? null : index)}
                style={{ cursor: "pointer" }}
                aria-label={`${point.timeString} on ${formatMonthDay(point.swumOn)}${point.meetName ? `, ${point.meetName}` : ""}`}
              />
            </g>
          );
        })}

        {/* X-axis date labels */}
        {points.map((point, index) => {
          if (index % labelStride !== 0 && index !== points.length - 1) return null;
          const x = xFor(index);
          return (
            <text
              key={`xlabel-${point.swimId}`}
              x={x}
              y={height - 10}
              fontSize={11}
              fill="var(--color-text-secondary)"
              textAnchor="middle"
            >
              {formatMonthDay(point.swumOn)}
            </text>
          );
        })}
      </svg>

      <p className="text-xs text-text-secondary">
        Faster is higher. Dashed lines are cuts for the current age group.
      </p>

      {selectedIndex !== null && points[selectedIndex] && (
        <SelectedPointCard point={points[selectedIndex]} isPb={pbFlags[selectedIndex] ?? false} />
      )}
    </div>
  );
}

interface SelectedPointCardProps {
  point: {
    swumOn: string;
    timeString: string;
    meetName: string | null;
  };
  isPb: boolean;
}

function SelectedPointCard({ point, isPb }: SelectedPointCardProps) {
  return (
    <div className="rounded-[var(--radius-card)] border border-border bg-surface-soft p-3">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-text">
          {point.meetName ?? "Unknown meet"} · {formatMonthDay(point.swumOn)}
        </span>
        <span className="tabular-nums font-semibold text-text" style={{ fontVariantNumeric: "tabular-nums" }}>
          {point.timeString}
          {isPb && <span className="text-accent font-semibold"> · PB</span>}
        </span>
      </div>
    </div>
  );
}
