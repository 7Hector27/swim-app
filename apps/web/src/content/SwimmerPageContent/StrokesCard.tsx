"use client";

import { useMemo, useState } from "react";
import type {
  ParentScoreHistoryResponse,
  SwimStroke,
  TimesViewResponse,
} from "@swim-app/shared";

import styles from "./SwimmerPageContent.module.css";
import {
  CUT_LEVELS,
  STROKE_LABELS,
  STROKE_ORDER,
  chooseMeetCourse,
  meetTimesMaxLevel,
  pickStrongest,
  pickWeakest,
  primaryLevelsSetId,
  strokeAxesFromCoachGrades,
  strokeAxesFromMeetTimes,
  type CoachGradeAxis,
  type MeetTimeAxis,
} from "./strokesScoring";
import { levelNameForAverage } from "./helpers";

type Source = "coach" | "meets";
type ChartStyle = "radar" | "sorted";

interface StrokesCardProps {
  swimmerFirstName: string;
  scoreHistory: ParentScoreHistoryResponse | null;
  timesView: TimesViewResponse | null;
}

export default function StrokesCard({ swimmerFirstName, scoreHistory, timesView }: StrokesCardProps) {
  const [source, setSource] = useState<Source>("coach");
  const [chartStyle, setChartStyle] = useState<ChartStyle>("radar");

  const coachAxes = useMemo<CoachGradeAxis[]>(() => {
    const latest = scoreHistory?.points[scoreHistory.points.length - 1];
    return strokeAxesFromCoachGrades(latest?.screenGroupRollups ?? []);
  }, [scoreHistory]);

  const meetState = useMemo(() => {
    if (!timesView) return { axes: strokeAxesFromMeetTimes(null, null), hasAny: false };
    const course = chooseMeetCourse(timesView.courses, timesView.defaultCourse);
    const levelsSetId = primaryLevelsSetId(course);
    const axes = strokeAxesFromMeetTimes(course, levelsSetId);
    const hasAny = axes.some((axis) => axis.score !== null);
    return { axes, hasAny };
  }, [timesView]);

  const coachHasAny = coachAxes.some((axis) => axis.average !== null);
  if (!coachHasAny && !meetState.hasAny) return null;

  const activeHasAny = source === "coach" ? coachHasAny : meetState.hasAny;

  return (
    <section
      className={`${styles.rise} ${styles.riseD2} bg-surface-raised border border-border rounded-card`}
      aria-labelledby="strokes-card-title"
    >
      <div className="p-5 tablet:p-6 flex flex-col gap-5">
        {/* ── Header: title + chart-style toggle ───────────────────────── */}
        <div className="flex items-center justify-between gap-3">
          <h2 id="strokes-card-title" className="m-0 font-heading text-lg text-heading">
            Strokes
          </h2>
          <ChartStyleToggle value={chartStyle} onChange={setChartStyle} />
        </div>

        {/* ── Source toggle ─────────────────────────────────────────── */}
        <div
          role="radiogroup"
          aria-label="Stroke chart source"
          className="inline-flex p-0.5 rounded-full bg-surface-soft border border-border text-xs font-bold self-start"
        >
          <SourceButton
            label="Coach grades"
            active={source === "coach"}
            onClick={() => setSource("coach")}
          />
          <SourceButton
            label="Meet times"
            active={source === "meets"}
            onClick={() => setSource("meets")}
          />
        </div>

        {/* ── Empty source note ─────────────────────────────────────── */}
        {!activeHasAny ? (
          <p className="text-sm text-text-secondary">
            {source === "coach"
              ? `${swimmerFirstName} doesn't have any stroke ratings yet.`
              : `${swimmerFirstName} hasn't raced a stroke event yet.`}
          </p>
        ) : chartStyle === "radar" ? (
          source === "coach" ? (
            <CoachRadar axes={coachAxes} />
          ) : (
            <MeetRadar axes={meetState.axes} />
          )
        ) : source === "coach" ? (
          <CoachSorted axes={coachAxes} />
        ) : (
          <MeetSorted axes={meetState.axes} />
        )}
      </div>
    </section>
  );
}

// ── Toggles ────────────────────────────────────────────────────────────────

function ChartStyleToggle({ value, onChange }: { value: ChartStyle; onChange: (next: ChartStyle) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Chart style"
      className="inline-flex p-0.5 rounded-full bg-surface-soft border border-border"
    >
      <ChartStyleButton
        label="Radar chart"
        active={value === "radar"}
        onClick={() => onChange("radar")}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <polygon
            points="12,3 20,9 17,20 7,20 4,9"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <polygon
            points="12,8 16,10.5 14.5,16 9.5,16 8,10.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      </ChartStyleButton>
      <ChartStyleButton
        label="Sorted bars"
        active={value === "sorted"}
        onClick={() => onChange("sorted")}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="4" y="5" width="16" height="3" rx="1.2" fill="currentColor" />
          <rect x="4" y="10.5" width="11" height="3" rx="1.2" fill="currentColor" />
          <rect x="4" y="16" width="6" height="3" rx="1.2" fill="currentColor" />
        </svg>
      </ChartStyleButton>
    </div>
  );
}

function ChartStyleButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-label={label}
      aria-checked={active}
      onClick={onClick}
      className="flex items-center justify-center w-11 h-11 rounded-full"
      style={{
        background: active ? "var(--color-section)" : "transparent",
        color: active ? "var(--color-text-on-section)" : "var(--color-text-secondary)",
      }}
    >
      {children}
    </button>
  );
}

function SourceButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className="min-h-11 px-3 rounded-full"
      style={{
        background: active ? "var(--color-section)" : "transparent",
        color: active ? "var(--color-text-on-section)" : "var(--color-text-secondary)",
      }}
    >
      {label}
    </button>
  );
}

// ── Coach grades views ────────────────────────────────────────────────────

function CoachRadar({ axes }: { axes: CoachGradeAxis[] }) {
  const strongest = pickStrongest(axes);
  const rated = axes.filter((axis) => axis.average !== null);
  // Only call out "Most room" when there's a real contrast — one stroke
  // can't be both strongest and the most room; two is the minimum where
  // the two labels point at different strokes.
  const weakest = rated.length >= 2
    ? pickWeakest(axes.filter((axis) => axis.stroke !== strongest?.stroke))
    : null;
  return (
    <div className="grid grid-cols-1 tablet:grid-cols-[1fr_200px] gap-6 items-center">
      <RadarChart
        max={5}
        rings={5}
        ringLabel={(ring) => (ring === 0 ? "" : `${ring}`)}
        axes={axes.map((axis) => ({
          stroke: axis.stroke,
          value: axis.average,
          isStrongest: strongest?.stroke === axis.stroke,
          hasData: axis.average !== null,
          missingNote: "Not rated yet",
        }))}
        drawShape={rated.length >= 3}
      />
      <div className="flex flex-col gap-4">
        <SideCallout
          label="STRONGEST STROKE"
          strokeLabel={strongest ? STROKE_LABELS[strongest.stroke] : "No data yet"}
          sub={
            strongest && strongest.average !== null
              ? `${strongest.average.toFixed(1)} · ${levelNameForAverage(strongest.average)}`
              : "No ratings yet"
          }
          accent
        />
        {weakest && weakest.average !== null && (
          <SideCallout
            label="MOST ROOM TO GROW"
            strokeLabel={STROKE_LABELS[weakest.stroke]}
            sub={weakest.average.toFixed(1)}
          />
        )}
      </div>
    </div>
  );
}

function CoachSorted({ axes }: { axes: CoachGradeAxis[] }) {
  const rated = axes.filter((axis) => axis.average !== null);
  const unrated = axes.filter((axis) => axis.average === null);
  rated.sort((a, b) => (b.average ?? 0) - (a.average ?? 0));
  // Only mark a "strongest" when there's something to contrast against.
  const strongestStroke = rated.length >= 2 ? rated[0]?.stroke ?? null : null;
  return (
    <ul className="m-0 p-0 list-none flex flex-col gap-4">
      {rated.map((axis) => (
        <SortedRow
          key={axis.stroke}
          label={STROKE_LABELS[axis.stroke]}
          value={axis.average}
          valueString={axis.average !== null ? axis.average.toFixed(1) : ""}
          subRight={axis.average !== null ? levelNameForAverage(axis.average) : ""}
          progress={axis.average !== null ? Math.max(0, Math.min(1, (axis.average - 1) / 4)) : 0}
          isStrongest={axis.stroke === strongestStroke}
          marks={[0.25, 0.5, 0.75]}
        />
      ))}
      {unrated.map((axis) => (
        <li
          key={axis.stroke}
          className={`${STROKE_ROW} py-2`}
        >
          <span className="text-sm text-text-secondary">{STROKE_LABELS[axis.stroke]}</span>
          <span className="text-right text-sm text-text-secondary tablet:text-left">Not rated yet</span>
        </li>
      ))}
    </ul>
  );
}

// ── Meet times views ──────────────────────────────────────────────────────

function MeetRadar({ axes }: { axes: MeetTimeAxis[] }) {
  const max = meetTimesMaxLevel(axes);
  const strongest = pickStrongest(axes);
  const rated = axes.filter((axis) => axis.score !== null);
  // Same rule as Coach grades: two raced strokes is the minimum before
  // "Most room to grow" names a distinct one.
  const weakest = rated.length >= 2
    ? pickWeakest(axes.filter((axis) => axis.stroke !== strongest?.stroke))
    : null;
  const missingStrokes = axes.filter((axis) => axis.score === null);
  return (
    <div className="grid grid-cols-1 tablet:grid-cols-[1fr_200px] gap-6 items-center">
      <RadarChart
        max={max}
        rings={max}
        ringLabel={(ring) => CUT_LEVELS[ring - 1] ?? ""}
        axes={axes.map((axis) => ({
          stroke: axis.stroke,
          value: axis.score,
          isStrongest: strongest?.stroke === axis.stroke,
          hasData: axis.score !== null,
          missingNote: "No meet yet",
        }))}
        drawShape={rated.length >= 3}
      />
      <div className="flex flex-col gap-4">
        <SideCallout
          label="STRONGEST STROKE"
          strokeLabel={strongest ? STROKE_LABELS[strongest.stroke] : "No data yet"}
          sub={describeMeetAxis(strongest)}
          accent
        />
        {weakest && (
          <SideCallout
            label="MOST ROOM TO GROW"
            strokeLabel={STROKE_LABELS[weakest.stroke]}
            sub={describeMeetAxis(weakest)}
          />
        )}
        {missingStrokes.length > 0 && (
          <p className="text-xs text-text-secondary">
            {missingStrokes.map((axis) => STROKE_LABELS[axis.stroke]).join(", ")}
            {" "}fill in after the first race in each.
          </p>
        )}
      </div>
    </div>
  );
}

function describeMeetAxis(axis: MeetTimeAxis | null): string {
  if (!axis || axis.score === null) return "No meet yet";
  if (axis.reachedLevelName === null && axis.nextLevelName) {
    const away = axis.secondsToNext?.toFixed(2);
    return away ? `${away} s to ${axis.nextLevelName}` : `${axis.nextLevelName} cut ahead`;
  }
  if (axis.nextLevelName && axis.secondsToNext !== null) {
    return `${axis.reachedLevelName} · ${axis.secondsToNext.toFixed(2)} s to ${axis.nextLevelName}`;
  }
  return axis.reachedLevelName ?? "Under B";
}

function MeetSorted({ axes }: { axes: MeetTimeAxis[] }) {
  const max = meetTimesMaxLevel(axes);
  const rated = axes.filter((axis) => axis.score !== null);
  const unrated = axes.filter((axis) => axis.score === null);
  rated.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const strongestStroke = rated.length >= 2 ? rated[0]?.stroke ?? null : null;
  const marks = Array.from({ length: max }, (_unused, index) => (index + 1) / max);
  return (
    <ul className="m-0 p-0 list-none flex flex-col gap-4">
      {rated.map((axis) => (
        <SortedRow
          key={axis.stroke}
          label={STROKE_LABELS[axis.stroke]}
          value={axis.score}
          valueString={axis.reachedLevelName ?? "Under B"}
          subRight={
            axis.nextLevelName && axis.secondsToNext !== null
              ? `${axis.secondsToNext.toFixed(2)} s to ${axis.nextLevelName}`
              : "At top cut"
          }
          progress={axis.score !== null ? Math.max(0, Math.min(1, axis.score / max)) : 0}
          isStrongest={axis.stroke === strongestStroke}
          marks={marks.slice(0, -1)}
        />
      ))}
      {unrated.map((axis) => (
        <li
          key={axis.stroke}
          className={`${STROKE_ROW} py-2`}
        >
          <span className="text-sm text-text-secondary">{STROKE_LABELS[axis.stroke]}</span>
          <span className="text-right text-sm text-text-secondary tablet:text-left">No meet yet</span>
        </li>
      ))}
    </ul>
  );
}

// ── Shared layout bits ────────────────────────────────────────────────────

function SideCallout({
  label,
  strokeLabel,
  sub,
  accent,
}: {
  label: string;
  strokeLabel: string;
  sub: string;
  accent?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-bold tracking-wider uppercase text-text-secondary">
        {label}
      </span>
      <span
        className="font-bold text-base leading-tight"
        style={{ color: accent ? "var(--color-accent)" : "var(--color-heading)" }}
      >
        {strokeLabel}
      </span>
      <span className="text-sm text-text-secondary">{sub}</span>
    </div>
  );
}

// On a phone the bar drops under its stroke's name so it keeps the full width.
const STROKE_ROW =
  "grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 tablet:grid-cols-[140px_1fr_110px]";

interface SortedRowProps {
  label: string;
  value: number | null;
  valueString: string;
  subRight: string;
  progress: number;
  isStrongest: boolean;
  marks: number[];
}

function SortedRow({
  label,
  valueString,
  subRight,
  progress,
  isStrongest,
  marks,
}: SortedRowProps) {
  return (
    <li
      className={`${STROKE_ROW} py-1`}
    >
      <div className="min-w-0 text-sm">
        <span className="font-bold text-heading">{label}</span>
        {isStrongest && (
          <span className="ml-1 font-extrabold text-accent">{" · Strongest"}</span>
        )}
      </div>
      <div className="relative order-last col-span-2 h-2 rounded-full bg-surface-soft tablet:order-none tablet:col-span-1">
        <span
          className={styles.grow}
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            height: 8,
            width: `${Math.max(2, progress * 100)}%`,
            borderRadius: 999,
            background: isStrongest
              ? "var(--color-accent)"
              : "color-mix(in srgb, var(--color-accent) 45%, transparent)",
          }}
        />
        {marks.map((mark) => (
          <span
            key={mark}
            aria-hidden="true"
            className="absolute top-1/2 h-2 w-px -translate-y-1/2 bg-border"
            style={{ left: `${mark * 100}%` }}
          />
        ))}
      </div>
      <div className="text-right text-sm">
        <div className="font-bold text-heading">{valueString}</div>
        <div className="text-xs text-text-secondary">{subRight}</div>
      </div>
    </li>
  );
}

// ── Radar chart ────────────────────────────────────────────────────────────

interface RadarAxisView {
  stroke: SwimStroke;
  value: number | null;
  isStrongest: boolean;
  hasData: boolean;
  missingNote: string;
}

interface RadarChartProps {
  max: number;
  rings: number;
  ringLabel: (ring: number) => string;
  axes: RadarAxisView[];
  drawShape: boolean;
}

// ViewBox sized so the longest label ("Breaststroke") + its "No meet yet"
// sub-line never clip at 320px wide on phone or at desktop widths. Chart
// circle keeps a 1:1 aspect; labels get wide side gutters.
const RADAR_WIDTH = 340;
const RADAR_HEIGHT = 240;
const RADAR_CENTER_X = RADAR_WIDTH / 2;
const RADAR_CENTER_Y = RADAR_HEIGHT / 2 + 4;
const RADAR_RADIUS = 80;
const RADAR_LABEL_OFFSET = 14;

function RadarChart({ max, rings, ringLabel, axes, drawShape }: RadarChartProps) {
  const count = axes.length;
  // Axis angles — top = free, rotate clockwise so free→back→breast→fly→im
  // lands at 12 → 2 → 5 → 7 → 10 o'clock in the SVG coordinate space.
  const anglesByIndex = STROKE_ORDER.map(
    (_stroke, index) => -Math.PI / 2 + (index * 2 * Math.PI) / count,
  );

  const pointFor = (index: number, distance: number) => {
    const angle = anglesByIndex[index]!;
    return {
      x: RADAR_CENTER_X + Math.cos(angle) * distance,
      y: RADAR_CENTER_Y + Math.sin(angle) * distance,
    };
  };

  // Anchor labels by quadrant: top / bottom axes are middle-anchored so
  // the word sits centered over the spoke; right-side axes anchor at
  // "start" (text grows rightward into the right gutter); left-side at
  // "end" (text grows leftward into the left gutter). Nothing spills
  // outside the viewBox because the gutters are sized for the longest
  // label + its "No meet yet" sub-line.
  const anchorFor = (angle: number): "start" | "middle" | "end" => {
    if (Math.abs(Math.cos(angle)) < 0.15) return "middle";
    return Math.cos(angle) > 0 ? "start" : "end";
  };

  const ringPoints = (ring: number) =>
    STROKE_ORDER.map((_stroke, index) => {
      const point = pointFor(index, (RADAR_RADIUS * ring) / rings);
      return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
    }).join(" ");

  const shapePath =
    drawShape &&
    axes.every((axis) => axis.value !== null)
      ? STROKE_ORDER.map((_stroke, index) => {
          const axis = axes.find((candidate) => candidate.stroke === STROKE_ORDER[index])!;
          const value = axis.value ?? 0;
          const distance = (RADAR_RADIUS * value) / max;
          const point = pointFor(index, distance);
          return `${index === 0 ? "M" : "L"}${point.x.toFixed(1)},${point.y.toFixed(1)}`;
        }).join(" ") + " Z"
      : null;

  const summary = axes
    .map((axis) => {
      if (axis.value === null) return `${STROKE_LABELS[axis.stroke]}: ${axis.missingNote}`;
      return `${STROKE_LABELS[axis.stroke]}: ${axis.value.toFixed(1)}`;
    })
    .join(", ");

  return (
    <svg
      viewBox={`0 0 ${RADAR_WIDTH} ${RADAR_HEIGHT}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`Strokes radar. ${summary}.`}
      className="w-full max-w-[340px] mx-auto"
    >
      {/* Rings */}
      {Array.from({ length: rings }, (_unused, index) => index + 1).map((ring) => (
        <polygon
          key={ring}
          points={ringPoints(ring)}
          fill="none"
          stroke="var(--color-border)"
          strokeWidth={1}
        />
      ))}
      {/* Ring labels — sit just LEFT of the top spoke (text-anchor="end")
          so they never land on a dot or on the spoke itself. */}
      {Array.from({ length: rings }, (_unused, index) => index + 1).map((ring) => {
        const point = pointFor(0, (RADAR_RADIUS * ring) / rings);
        const label = ringLabel(ring);
        if (!label) return null;
        return (
          <text
            key={`ring-label-${ring}`}
            x={RADAR_CENTER_X - 6}
            y={point.y + 3}
            textAnchor="end"
            fontSize="13"
            fill="var(--color-text-secondary)"
            fontFamily="Figtree, system-ui"
          >
            {label}
          </text>
        );
      })}
      {/* Axes */}
      {STROKE_ORDER.map((_stroke, index) => {
        const outer = pointFor(index, RADAR_RADIUS);
        const axis = axes[index]!;
        return (
          <line
            key={`axis-${index}`}
            x1={RADAR_CENTER_X}
            y1={RADAR_CENTER_Y}
            x2={outer.x}
            y2={outer.y}
            stroke={axis.hasData ? "var(--color-border)" : "var(--color-placeholder-border)"}
            strokeWidth={1}
            strokeDasharray={axis.hasData ? undefined : "3 4"}
          />
        );
      })}
      {/* Filled shape */}
      {shapePath && (
        <path
          className={styles.fade}
          d={shapePath}
          fill="var(--color-accent)"
          fillOpacity={0.16}
          stroke="var(--color-accent)"
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      )}
      {/* Points */}
      {STROKE_ORDER.map((_stroke, index) => {
        const axis = axes[index]!;
        if (!axis.hasData || axis.value === null) return null;
        const distance = (RADAR_RADIUS * axis.value) / max;
        const point = pointFor(index, distance);
        return (
          <circle
            key={`point-${index}`}
            className={styles.pop}
            style={{ animationDelay: `${300 + index * 40}ms` }}
            cx={point.x}
            cy={point.y}
            r={axis.isStrongest ? 5.5 : 4}
            fill={axis.isStrongest ? "var(--color-accent)" : "var(--color-surface-raised)"}
            stroke="var(--color-accent)"
            strokeWidth={2}
          />
        );
      })}
      {/* Axis labels */}
      {STROKE_ORDER.map((stroke, index) => {
        const label = STROKE_LABELS[stroke];
        const point = pointFor(index, RADAR_RADIUS + RADAR_LABEL_OFFSET);
        const axis = axes[index]!;
        const angle = anglesByIndex[index]!;
        const anchor = anchorFor(angle);
        return (
          <g key={`label-${index}`}>
            <text
              x={point.x}
              y={point.y}
              fontSize="14"
              fontWeight={axis.isStrongest ? 800 : 600}
              textAnchor={anchor}
              fill={axis.hasData ? "var(--color-heading)" : "var(--color-text-secondary)"}
              fontFamily="Figtree, system-ui"
            >
              {label}
            </text>
            {!axis.hasData && (
              <text
                x={point.x}
                y={point.y + 14}
                fontSize="13"
                textAnchor={anchor}
                fill="var(--color-text-secondary)"
                fontFamily="Figtree, system-ui"
              >
                {axis.missingNote}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
