"use client";

import { useMemo, useState } from "react";
import type {
  Course,
  ParentGolfScoreTrendsResponse,
  ParentSwimmer,
  TimesViewCourseBlock,
  TimesViewEventCard,
  TimesViewCutLine,
  TimesViewHistoryRow,
  TimesViewResponse,
} from "@swim-app/shared";

import SwimTag from "@/components/SwimTag";
import TimeStandardsSheet from "@/components/TimeStandardsSheet";
import { eventCuts } from "@/lib/eventCuts";
import { swimTime } from "@/lib/swimLabels";
import {
  formatCourseLabel,
  formatEventName,
  formatShortMonthDay,
  progressToNextCut,
  spacedLabels,
  timeWithUnit,
} from "../helpers";
import LoadFailedCard from "../LoadFailedCard";
import { useElementWidth } from "../useElementWidth";
import styles from "../SwimmerPageContent.module.css";
import type { SectionResult } from "../SwimmerPageContent";
import TimesEmpty from "../empty/TimesEmpty";

interface TimesPanelProps {
  swimmer: ParentSwimmer;
  timesView: SectionResult<TimesViewResponse>;
  golfScore: SectionResult<ParentGolfScoreTrendsResponse>;
}

const MEET_PAGE_SIZE = 5;
const COURSE_ORDER: Course[] = ["scy", "scm", "lcm"];

export default function TimesPanel({
  swimmer,
  timesView,
  golfScore,
}: TimesPanelProps) {
  const view = timesView.ok ? timesView.data : null;
  const golfVisible =
    golfScore.ok &&
    golfScore.data.trends.some((trend) =>
      trend.byCategory.some((category) =>
        category.points.some(
          (point) =>
            point.timeSeconds !== null && point.strokeCountValue !== null,
        ),
      ),
    );

  if (!view) {
    return (
      <>
        <LoadFailedCard what={`${swimmer.firstName}’s times`} />
        {golfVisible && golfScore.ok && (
          <GolfSummaryCard trends={golfScore.data.trends} />
        )}
      </>
    );
  }

  if (view.courses.length === 0) {
    // Golf keeps showing even when meet history is empty, per README.
    return (
      <>
        <TimesEmpty swimmerFirstName={swimmer.firstName} />
        {golfVisible && golfScore.ok && (
          <GolfSummaryCard trends={golfScore.data.trends} />
        )}
      </>
    );
  }

  return (
    <TimesBody
      view={view}
      swimmerFirstName={swimmer.firstName}
      golfVisible={golfVisible}
      golfTrends={golfScore.ok ? golfScore.data.trends : []}
    />
  );
}

// ── Body (with an active view) ──────────────────────────────────────────────

interface TimesBodyProps {
  view: TimesViewResponse;
  swimmerFirstName: string;
  golfVisible: boolean;
  golfTrends: ParentGolfScoreTrendsResponse["trends"];
}

function TimesBody({
  view,
  swimmerFirstName,
  golfVisible,
  golfTrends,
}: TimesBodyProps) {
  const availableCourses = useMemo(
    () =>
      COURSE_ORDER.filter((course) =>
        view.courses.some((block) => block.course === course),
      ),
    [view.courses],
  );
  const [course, setCourse] = useState<Course>(() =>
    availableCourses.includes(view.defaultCourse)
      ? view.defaultCourse
      : (availableCourses[0] ?? "scy"),
  );
  const activeBlock: TimesViewCourseBlock | undefined =
    view.courses.find((block) => block.course === course) ?? view.courses[0];
  const events = activeBlock?.events ?? [];
  const firstEvent = events[0];
  const [eventKey, setEventKey] = useState<string>(() =>
    firstEvent ? `${firstEvent.eventDistance}|${firstEvent.eventStroke}` : "",
  );
  const activeEvent =
    events.find(
      (event) => `${event.eventDistance}|${event.eventStroke}` === eventKey,
    ) ??
    firstEvent ??
    null;

  const [standardsOpen, setStandardsOpen] = useState(false);

  if (!activeBlock || !activeEvent) {
    return <TimesEmpty swimmerFirstName={swimmerFirstName} />;
  }

  const cuts = eventCuts(activeEvent, activeBlock.sets);
  const nextCut = cuts?.next ?? null;
  const secondsToNext = cuts?.secondsToNext ?? null;

  const chartHistory = activeEvent.history
    .filter((row) => !row.isDq && row.timeHundredths !== null)
    .slice()
    .reverse(); // API returns newest-first; chart plots oldest → newest.

  const firstTimePoint = chartHistory[0];
  const lastTimePoint = chartHistory[chartHistory.length - 1];
  const cutPercent =
    nextCut && activeEvent.bestTimeHundredths !== null
      ? progressToNextCut(
          activeEvent.bestTimeHundredths,
          cuts?.current ?? null,
          nextCut,
          firstTimePoint?.timeHundredths ?? null,
        )
      : null;
  const fasterSinceFirst =
    firstTimePoint && lastTimePoint && firstTimePoint !== lastTimePoint
      ? (
          (firstTimePoint.timeHundredths! - lastTimePoint.timeHundredths!) /
          100
        ).toFixed(2)
      : null;

  return (
    <>
      {/* ── Event + course pills ─────────────────────────────────── */}
      <div className="flex gap-1.5 flex-wrap">
        {events.map((event) => {
          const key = `${event.eventDistance}|${event.eventStroke}`;
          const isActive = key === eventKey;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={isActive}
              onClick={() => setEventKey(key)}
              className={`${styles.press} inline-flex items-center min-h-11 px-3.5 rounded-full text-sm font-bold whitespace-nowrap border ${
                isActive
                  ? "bg-section text-text-on-section border-transparent"
                  : "bg-surface-raised text-heading border-border"
              }`}
            >
              {formatEventName(event.eventDistance, event.eventStroke)}
            </button>
          );
        })}
        {availableCourses.length > 1 &&
          availableCourses.map((candidate) => {
            const isActive = candidate === course;
            return (
              <button
                key={candidate}
                type="button"
                aria-pressed={isActive}
                onClick={() => setCourse(candidate)}
                className={`${styles.press} inline-flex items-center min-h-11 px-3.5 rounded-full text-sm font-bold whitespace-nowrap border ${
                  isActive
                    ? "bg-section text-text-on-section border-transparent"
                    : "bg-surface-raised text-heading border-border"
                }`}
              >
                {formatCourseLabel(candidate)}
              </button>
            );
          })}
      </div>

      {/* ── Navy PB lead block ──────────────────────────────────── */}
      <div
        className={`${styles.rise} bg-section text-text-on-section rounded-media p-6 tablet:p-8`}
      >
        <div className="grid grid-cols-1 tablet:grid-cols-[300px_1fr] gap-7 tablet:gap-8 items-start">
          <div>
            <h2 className="m-0 font-body text-xs font-bold tracking-wider uppercase text-text-secondary-on-section">
              {formatEventName(
                activeEvent.eventDistance,
                activeEvent.eventStroke,
              )}{" "}
              · {formatCourseLabel(course)}
            </h2>
            <div className="mt-2 flex items-center gap-2 text-sm font-bold text-accent-on-section">
              <span aria-hidden="true">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z" />
                  <path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" />
                </svg>
              </span>
              Personal best
            </div>
            <div
              className="mt-1 font-heading"
              style={{
                fontSize: "56px",
                lineHeight: 1.1,
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {activeEvent.bestTimeString ?? "No times yet"}
              {activeEvent.bestTimeString &&
                !activeEvent.bestTimeString.includes(":") && (
                  <span className="sr-only"> seconds</span>
                )}
            </div>
            {activeEvent.bestMeetName && activeEvent.bestSwumOn && (
              <div className="mt-1 text-sm text-text-secondary-on-section">
                {activeEvent.bestMeetName} ·{" "}
                {formatShortMonthDay(activeEvent.bestSwumOn)}
              </div>
            )}

            <div className="mt-5 flex flex-col gap-2.5">
              {fasterSinceFirst !== null &&
                Number(fasterSinceFirst) > 0 &&
                firstTimePoint && (
                  <SideStat
                    label={`Faster since ${formatShortMonthDay(firstTimePoint.swumOn)}`}
                    value={`${fasterSinceFirst} s`}
                    positive
                  />
                )}
              {nextCut && secondsToNext !== null && (
                <div className="bg-card text-text-on-section border border-divider-section rounded-card p-3 px-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      id="next-cut-label"
                      className="text-sm text-text-secondary-on-section"
                    >
                      To {nextCut.levelName} cut
                    </span>
                    <b className="text-base">{secondsToNext.toFixed(2)} s</b>
                  </div>
                  {cutPercent !== null && (
                    <div
                      role="progressbar"
                      aria-labelledby="next-cut-label"
                      aria-valuenow={cutPercent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="mt-2 h-1.5 rounded-full bg-divider-section"
                    >
                      <span
                        className={styles.grow}
                        style={{
                          display: "block",
                          width: `${cutPercent}%`,
                          height: 6,
                          borderRadius: 999,
                          background: "var(--color-accent-on-section)",
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="min-w-0">
            <TimesChart
              history={chartHistory}
              swimmerFirstName={swimmerFirstName}
              event={activeEvent}
              nextCut={nextCut}
              course={course}
            />
          </div>
        </div>
      </div>

      {/* ── Cuts card ──────────────────────────────────────────── */}
      <CutsCard activeBlock={activeBlock} activeEvent={activeEvent} />
      <button
        type="button"
        onClick={() => setStandardsOpen(true)}
        className="min-h-11 self-start text-sm font-bold text-accent"
      >
        View time standards
      </button>
      <TimeStandardsSheet
        open={standardsOpen}
        onClose={() => setStandardsOpen(false)}
        swimmer={{ firstName: swimmerFirstName, sex: view.swimmer.sex }}
        block={activeBlock}
        activeEventKey={`${activeEvent.eventDistance}|${activeEvent.eventStroke}`}
      />

      {/* ── Meet history pager ─────────────────────────────────── */}
      {activeEvent.history.length > 0 && (
        <MeetHistoryCard
          // A new event starts back on its first page.
          key={`${course}|${activeEvent.eventDistance}|${activeEvent.eventStroke}`}
          history={activeEvent.history}
        />
      )}

      {/* ── Golf score summary ─────────────────────────────────── */}
      {golfVisible && <GolfSummaryCard trends={golfTrends} />}
    </>
  );
}

// Sub-stat chip used inside the navy block.
function SideStat({
  label,
  value,
  positive,
}: {
  label: string;
  value: string;
  positive?: boolean;
}) {
  return (
    <div className="bg-card text-text-on-section border border-divider-section rounded-card px-3.5 py-3">
      <div className="flex justify-between items-baseline gap-2">
        <span className="text-sm text-text-secondary-on-section">{label}</span>
        <b
          className="text-base"
          style={{
            color: positive ? "var(--color-success-on-section)" : undefined,
          }}
        >
          {value}
        </b>
      </div>
    </div>
  );
}

// ── Chart ───────────────────────────────────────────────────────────────────

// The chart is drawn at its real width, so one SVG unit is one pixel and the
// labels stay readable on a phone. The fallback covers the first render.
const FALLBACK_CHART_WIDTH = 660;
const CHART_HEIGHT = 300;
const LABEL_SIZE = 12;
// Rough width of one character at LABEL_SIZE, for spacing the date labels.
const LABEL_CHARACTER_WIDTH = 6.5;
const LEFT_PAD = 44;
const RIGHT_PAD = 14;
const TOP_PAD = 14;
const BOTTOM_PAD = 30;

// Ticks are whole-second values; the chart labels never read "32.5s." At
// larger ranges we jump 5, 10, 15, 30… so ~5 ticks always fit.
function niceStep(approx: number): number {
  const candidates = [1, 2, 5, 10, 15, 30, 60, 120, 300];
  for (const candidate of candidates) {
    if (candidate >= approx) return candidate;
  }
  return 600;
}

function formatTickLabel(value: number): string {
  return `${Math.round(value)}s`;
}

// First-occurrence index per unique x-axis date. Keeping the index aligned
// with the data array lets the renderer anchor the label to the first swim
// of the day — later same-day swims piggyback on that single label.
function uniqueDateFirstIndices(dates: string[]): number[] {
  const seen = new Set<string>();
  const indices: number[] = [];
  dates.forEach((date, index) => {
    if (!seen.has(date)) {
      seen.add(date);
      indices.push(index);
    }
  });
  return indices;
}

interface TimesChartProps {
  history: TimesViewHistoryRow[];
  swimmerFirstName: string;
  event: TimesViewEventCard;
  // The next cut not reached yet. Only this one is drawn.
  nextCut: TimesViewCutLine | null;
  course: Course;
}

function TimesChart({
  history,
  swimmerFirstName,
  event,
  nextCut,
  course,
}: TimesChartProps) {
  const [fromZero, setFromZero] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const { ref: chartRef, width: chartWidth } =
    useElementWidth<HTMLDivElement>(FALLBACK_CHART_WIDTH);

  if (history.length < 2) {
    return (
      <p className="text-sm text-text-secondary-on-section">
        A chart appears once {swimmerFirstName} has two swims in this event.
      </p>
    );
  }

  const timesSec = history.map((row) => (row.timeHundredths as number) / 100);
  const minTime = Math.min(...timesSec);
  const maxTime = Math.max(...timesSec);

  const nextCutSec = nextCut ? nextCut.cutHundredths / 100 : null;

  // Scale. Whole-second ticks via niceStep; aim for ~5 ticks so even wide
  // ranges stay readable. Close-up includes the next cut so the dashed
  // line sits inside the plot, not clipped off the top.
  const effMin = fromZero
    ? 0
    : nextCutSec !== null
      ? Math.min(minTime, nextCutSec)
      : minTime;
  const effMax = nextCutSec !== null ? Math.max(maxTime, nextCutSec) : maxTime;
  const span = Math.max(effMax - effMin, 1);
  const step = niceStep(span / 5);
  const yMin = fromZero ? 0 : Math.floor((effMin - step * 0.5) / step) * step;
  const yMax = Math.ceil((effMax + step * 0.5) / step) * step;
  const yRange = yMax - yMin;

  const plotLeft = LEFT_PAD;
  const plotRight = chartWidth - RIGHT_PAD;
  const plotTop = TOP_PAD;
  const plotBottom = CHART_HEIGHT - BOTTOM_PAD;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;

  function xFor(index: number): number {
    if (history.length === 1) return plotLeft + plotW / 2;
    return plotLeft + (plotW * index) / (history.length - 1);
  }

  // Faster is HIGHER: lowest time pins to top of plot area (small y), highest
  // time pins to bottom (large y).
  function yFor(seconds: number): number {
    const normalized = (seconds - yMin) / yRange;
    return plotTop + normalized * plotH;
  }

  // Y-axis ticks every `step` from yMin to yMax inclusive.
  const tickValues: number[] = [];
  for (let value = yMin; value <= yMax + step * 0.001; value += step) {
    tickValues.push(Number(value.toFixed(4)));
  }

  const points = history.map((row, index) => ({
    index,
    row,
    x: xFor(index),
    y: yFor((row.timeHundredths as number) / 100),
  }));

  const linePath = points
    .map(
      (point, index) =>
        `${index === 0 ? "M" : "L"}${point.x.toFixed(1)},${point.y.toFixed(1)}`,
    )
    .join(" ");
  const areaPath = `${linePath} L${points[points.length - 1]!.x.toFixed(1)},${plotBottom} L${points[0]!.x.toFixed(1)},${plotBottom} Z`;

  // X-axis: one label per swim date, at the first swim of that day, kept inside
  // the chart and leaving out any that would touch.
  const labelWidth =
    Math.max(...history.map((row) => formatShortMonthDay(row.swumOn).length)) *
    LABEL_CHARACTER_WIDTH;
  const dateLabels = spacedLabels(
    uniqueDateFirstIndices(history.map((row) => row.swumOn)).map(
      (index) => ({
        row: history[index]!,
        x: Math.min(
          Math.max(xFor(index), plotLeft + labelWidth / 2),
          plotRight - labelWidth / 2,
        ),
      }),
    ),
    labelWidth + 12,
  );

  const firstRow = history[0]!;
  const lastRow = history[history.length - 1]!;
  // The current personal best. isPb can't pick it: the server sets it on every
  // swim that beat all earlier ones. A later tie doesn't take the mark.
  const pbIndex = timesSec.indexOf(minTime);

  // Tooltip (focus) dims.
  const TOOLTIP_W = 160;
  const TOOLTIP_H = 54;
  const TOOLTIP_GAP = 14;

  function tooltipRect(
    pointX: number,
    pointY: number,
  ): { x: number; y: number } {
    const halfWidth = TOOLTIP_W / 2;
    let x = pointX - halfWidth;
    const maxX = plotRight - TOOLTIP_W;
    if (x < plotLeft) x = plotLeft;
    if (x > maxX) x = maxX;
    let y = pointY - TOOLTIP_H - TOOLTIP_GAP;
    if (y < plotTop) y = pointY + TOOLTIP_GAP;
    return { x, y };
  }

  return (
    <div ref={chartRef}>
      <div className="flex justify-between items-center gap-2 flex-wrap">
        <span className="inline-flex items-center gap-3 text-sm text-text-secondary-on-section">
          <span>Faster is higher</span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block w-2.5 h-2.5 rounded-full"
              style={{ background: "var(--color-pb)" }}
            />
            <span className="font-bold text-text-on-section">PB</span>
          </span>
        </span>
        <div
          role="radiogroup"
          aria-label="Chart y-axis range"
          className="inline-flex p-0.5 rounded-full bg-card text-text-on-section border border-divider-section text-xs font-bold"
        >
          <button
            type="button"
            role="radio"
            aria-label="Close up on this swimmer's times"
            aria-checked={!fromZero}
            onClick={() => setFromZero(false)}
            className="min-h-11 px-3 rounded-full"
            style={{
              background: !fromZero
                ? "var(--color-text-on-section)"
                : "transparent",
              color: !fromZero
                ? "var(--color-section)"
                : "var(--color-text-secondary-on-section)",
            }}
          >
            Close up
          </button>
          <button
            type="button"
            role="radio"
            aria-label="Y-axis starts at zero"
            aria-checked={fromZero}
            onClick={() => setFromZero(true)}
            className="min-h-11 px-3 rounded-full"
            style={{
              background: fromZero
                ? "var(--color-text-on-section)"
                : "transparent",
              color: fromZero
                ? "var(--color-section)"
                : "var(--color-text-secondary-on-section)",
            }}
          >
            From 0
          </button>
        </div>
      </div>

      {showTable ? (
        <table className="mt-3 w-full text-sm">
          <caption className="sr-only">
            Meet times for this event, oldest first
          </caption>
          <thead>
            <tr>
              <th
                scope="col"
                className="text-left text-text-secondary-on-section font-bold py-1"
              >
                Meet
              </th>
              <th
                scope="col"
                className="text-left text-text-secondary-on-section font-bold py-1"
              >
                Date
              </th>
              <th
                scope="col"
                className="text-right text-text-secondary-on-section font-bold py-1"
              >
                Time
              </th>
            </tr>
          </thead>
          <tbody>
            {history.map((row, index) => (
              <tr key={row.swimId}>
                <td className="py-1">{row.meetName ?? "Meet"}</td>
                <td className="py-1">{formatShortMonthDay(row.swumOn)}</td>
                <td
                  className="py-1 text-right"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {row.timeString}
                  {index === pbIndex && (
                    <span className="ml-2 text-xs font-bold text-accent-on-section">
                      PB
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <svg
          viewBox={`0 0 ${chartWidth} ${CHART_HEIGHT}`}
          role="img"
          aria-label={`${formatEventName(event.eventDistance, event.eventStroke)} meet times chart. ${history.length} swims from ${formatShortMonthDay(firstRow.swumOn)} to ${formatShortMonthDay(lastRow.swumOn)}, ${minTime.toFixed(2)} to ${maxTime.toFixed(2)} seconds. Higher points on the chart mean faster times; the gold point is the personal best. Use Tab to move between swims.`}
          className="mt-3 block w-full"
          style={{ overflow: "visible" }}
        >
          {/* Gridlines + y-axis labels */}
          {tickValues.map((tickValue) => {
            const y = yFor(tickValue);
            return (
              <g key={tickValue}>
                <line
                  x1={plotLeft}
                  x2={plotRight}
                  y1={y}
                  y2={y}
                  stroke="var(--color-divider-section)"
                />
                <text
                  x={plotLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize={LABEL_SIZE}
                  fill="var(--color-text-secondary-on-section)"
                  fontFamily="Figtree, system-ui"
                >
                  {formatTickLabel(tickValue)}
                </text>
              </g>
            );
          })}

          {/* Area fill under the line */}
          <path
            className={styles.fade}
            d={areaPath}
            fill="var(--color-accent-on-section)"
            fillOpacity={0.1}
          />

          {/* Next unmade cut (single line, right-anchored label just above). */}
          {nextCut &&
            nextCutSec !== null &&
            nextCutSec >= yMin &&
            nextCutSec <= yMax &&
            (() => {
              const cutY = yFor(nextCutSec);
              return (
                <g className={styles.fade}>
                  <line
                    x1={plotLeft}
                    x2={plotRight}
                    y1={cutY}
                    y2={cutY}
                    stroke="var(--color-success-on-section)"
                    strokeWidth={2}
                    strokeDasharray="6 5"
                  />
                  <text
                    x={plotRight - 4}
                    y={cutY - 7}
                    textAnchor="end"
                    fontSize={LABEL_SIZE}
                    fontWeight="700"
                    fill="var(--color-success-on-section)"
                    fontFamily="Figtree, system-ui"
                  >
                    {nextCut.levelName} {nextCut.cutString}
                  </text>
                </g>
              );
            })()}

          {/* Line */}
          <path
            className={styles.draw}
            pathLength={1}
            d={linePath}
            fill="none"
            stroke="var(--color-accent-on-section)"
            strokeWidth={2.5}
            strokeLinejoin="round"
          />

          {/* Points. All swims render at the same radius; the PB is filled
              gold so the eye lands on it instantly. The next-cut line and
              the gold legend dot next to "Faster is higher" give the color
              its meaning. */}
          {points.map((point) => {
            const isPb = point.index === pbIndex;
            return (
              <circle
                key={point.row.swimId}
                cx={point.x}
                cy={point.y}
                r={5.5}
                fill={isPb ? "var(--color-pb)" : "var(--color-section)"}
                stroke={
                  isPb ? "var(--color-pb)" : "var(--color-accent-on-section)"
                }
                strokeWidth={2.5}
                tabIndex={0}
                role="img"
                aria-label={`${point.row.meetName ?? "Meet"}, ${formatShortMonthDay(point.row.swumOn)}: ${timeWithUnit(point.row.timeString, "seconds")}${isPb ? ", personal best" : ""}`}
                className={styles.pop}
                style={{
                  animationDelay: `${300 + point.index * 60}ms`,
                  cursor: "pointer",
                }}
                onFocus={() => setFocusedIndex(point.index)}
                onBlur={() =>
                  setFocusedIndex((current) =>
                    current === point.index ? null : current,
                  )
                }
                onMouseEnter={() => setFocusedIndex(point.index)}
                onMouseLeave={() =>
                  setFocusedIndex((current) =>
                    current === point.index ? null : current,
                  )
                }
              />
            );
          })}

          {/* X-axis date labels */}
          {dateLabels.map((label) => (
            <text
              key={`xlabel-${label.row.swimId}`}
              x={label.x}
              y={CHART_HEIGHT - 8}
              textAnchor="middle"
              fontSize={LABEL_SIZE}
              fill="var(--color-text-secondary-on-section)"
              fontFamily="Figtree, system-ui"
            >
              {formatShortMonthDay(label.row.swumOn)}
            </text>
          ))}

          {/* Focus ring + tooltip */}
          {focusedIndex !== null &&
            (() => {
              const point = points[focusedIndex];
              if (!point) return null;
              const { x, y } = tooltipRect(point.x, point.y);
              return (
                <g pointerEvents="none">
                  <circle
                    cx={point.x}
                    cy={point.y}
                    r={11}
                    fill="none"
                    stroke="var(--color-text-on-section)"
                    strokeWidth={2.5}
                  />
                  <rect
                    x={x}
                    y={y}
                    width={TOOLTIP_W}
                    height={TOOLTIP_H}
                    rx={10}
                    fill="var(--color-text-on-section)"
                  />
                  <text
                    x={x + 12}
                    y={y + 21}
                    fontSize="12"
                    fontWeight="700"
                    fill="var(--color-section)"
                    fontFamily="Figtree, system-ui"
                  >
                    {point.row.meetName ?? "Meet"}
                  </text>
                  <text
                    x={x + 12}
                    y={y + 40}
                    fontSize="12"
                    fill="var(--color-section)"
                    fontFamily="Figtree, system-ui"
                  >
                    {formatShortMonthDay(point.row.swumOn)}
                    {" · "}
                    <tspan fontWeight="800">
                      {timeWithUnit(point.row.timeString, "s")}
                    </tspan>
                    {focusedIndex === pbIndex && (
                      <tspan fontWeight="800">{" · PB"}</tspan>
                    )}
                  </text>
                </g>
              );
            })()}

          {/* Course + distance context (sr-only via aria-label; course chip
              exists separately above). No visible block needed. */}
          <title>{`${formatEventName(event.eventDistance, event.eventStroke)} · ${formatCourseLabel(course)}`}</title>
        </svg>
      )}

      <div className="mt-2">
        <button
          type="button"
          onClick={() => setShowTable((prev) => !prev)}
          aria-pressed={showTable}
          className="min-h-11 text-sm font-bold text-accent-on-section"
          style={{
            background: "transparent",
            border: 0,
            padding: 0,
            cursor: "pointer",
          }}
        >
          {showTable ? "Show as chart" : "Show as table"}
        </button>
      </div>
    </div>
  );
}

// ── Cuts card ───────────────────────────────────────────────────────────────

function CutsCard({
  activeBlock,
  activeEvent,
}: {
  activeBlock: TimesViewCourseBlock;
  activeEvent: TimesViewEventCard;
}) {
  // One row per (set, cut level) pair. Grouping lets a set that has
  // multiple levels (USA Swimming has B / BB / A / AA / AAA / AAAA) render
  // under one standards-set header so the parent reads "USA Swimming
  // motivational · Girls 10 & under" once.
  const groups = activeBlock.sets
    .map((summary) => {
      const chip = activeEvent.perSet.find(
        (entry) => entry.setId === summary.id,
      );
      const cuts = chip?.chartCutLines ?? [];
      return { summary, cuts };
    })
    .filter((group) => group.cuts.length > 0);

  if (groups.length === 0) return null;

  const pb = activeEvent.bestTimeHundredths;

  return (
    <div
      className={`${styles.rise} ${styles.riseD2} bg-surface-raised border border-border rounded-card`}
    >
      <div className="p-5 tablet:p-6 flex flex-col gap-5">
        <h2 className="m-0 font-heading text-lg text-heading">Cuts</h2>
        {groups.map((group) => {
          const header = group.summary.ageGroupLabel
            ? `${group.summary.name} · ${group.summary.ageGroupLabel}`
            : group.summary.name;
          return (
            <div key={group.summary.id} className="flex flex-col">
              <div className="text-xs font-bold tracking-wide uppercase text-text-secondary">
                {header}
              </div>
              <ul className="mt-2 list-none m-0 p-0">
                {group.cuts.map((cut, index) => {
                  const done = pb !== null && pb <= cut.cutHundredths;
                  const toGoSeconds =
                    pb === null ? null : (pb - cut.cutHundredths) / 100;
                  return (
                    <li
                      key={cut.levelName}
                      className={`flex items-center justify-between gap-3 py-3 ${
                        index === 0 ? "" : "border-t border-border"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-heading">
                          {cut.levelName}
                        </div>
                        <div className="text-xs text-text-secondary">
                          Cut {cut.cutString}
                        </div>
                      </div>
                      <div className="flex-none">
                        {done ? (
                          <span className="inline-flex items-center gap-1.5 text-sm font-bold text-success">
                            <svg
                              aria-hidden="true"
                              width="16"
                              height="16"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.6"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M20 6L9 17l-5-5" />
                            </svg>
                            Done
                          </span>
                        ) : (
                          <b
                            className="text-sm whitespace-nowrap"
                            style={{ color: "var(--color-accent)" }}
                          >
                            {toGoSeconds !== null
                              ? `${toGoSeconds.toFixed(2)} s to go`
                              : `Cut ${cut.cutString}`}
                          </b>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Meet history pager ──────────────────────────────────────────────────────

function MeetHistoryCard({ history }: { history: TimesViewHistoryRow[] }) {
  const [page, setPage] = useState(0);
  const pageCount = Math.ceil(history.length / MEET_PAGE_SIZE);
  const start = page * MEET_PAGE_SIZE;
  const rows = history.slice(start, start + MEET_PAGE_SIZE);

  return (
    <div
      className={`${styles.rise} ${styles.riseD3} bg-surface-raised border border-border rounded-card`}
    >
      <div className="p-5 tablet:p-6">
        <h2 className="m-0 font-heading text-lg text-heading">Meet history</h2>
        <div className="mt-2 flex flex-col">
          {rows.map((row, index) => (
            <div
              key={row.swimId}
              className={`flex flex-wrap justify-between items-center gap-x-3 gap-y-1 py-3 text-sm ${
                index === 0 ? "" : "border-t border-border"
              }`}
            >
              <span className="text-heading font-semibold">
                {row.meetName ?? "Meet"}{" "}
                <span className="text-text-secondary font-normal whitespace-nowrap">
                  · {formatShortMonthDay(row.swumOn)}
                </span>
              </span>
              <span className="ml-auto inline-flex items-center gap-2">
                {row.isPb && <SwimTag tone="pb">PB</SwimTag>}
                {row.isDq && (
                  <>
                    <span className="text-xs text-text-secondary whitespace-nowrap">
                      not counted
                    </span>
                    <SwimTag tone="dq">DQ</SwimTag>
                  </>
                )}
                <b
                  className={`tabular-nums ${row.isDq ? "text-text-secondary" : "text-heading"}`}
                >
                  {swimTime(row)}
                </b>
              </span>
            </div>
          ))}
        </div>
        {pageCount > 1 && (
          <div className="flex items-center justify-between pt-3 mt-1 border-t border-border text-sm text-text-secondary">
            <span>
              {start + 1} to {start + rows.length} of {history.length} swims
            </span>
            <span className="flex gap-1.5">
              <button
                type="button"
                aria-label="Previous page"
                disabled={page === 0}
                onClick={() => setPage((current) => Math.max(0, current - 1))}
                className="w-11 h-11 rounded-full border border-border flex items-center justify-center disabled:text-placeholder-border disabled:cursor-not-allowed"
              >
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M15 6l-6 6 6 6" />
                </svg>
              </button>
              <button
                type="button"
                aria-label="Next page"
                disabled={page >= pageCount - 1}
                onClick={() =>
                  setPage((current) => Math.min(pageCount - 1, current + 1))
                }
                className="w-11 h-11 rounded-full border border-border flex items-center justify-center disabled:text-placeholder-border disabled:cursor-not-allowed"
              >
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Golf summary card ──────────────────────────────────────────────────────

function GolfSummaryCard({
  trends,
}: {
  trends: ParentGolfScoreTrendsResponse["trends"];
}) {
  // Pick the latest category point (newest sessionDate, lowest golf score)
  // across every trend/category pair.
  let best: { score: number; label: string } | null = null;
  for (const trend of trends) {
    for (const category of trend.byCategory) {
      for (const point of category.points) {
        if (point.timeSeconds === null || point.strokeCountValue === null)
          continue;
        const score = point.timeSeconds + point.strokeCountValue;
        if (best === null || score < best.score) {
          best = { score, label: trend.skillName };
        }
      }
    }
  }

  if (best === null) return null;

  return (
    <div
      className={`${styles.rise} ${styles.riseD4} bg-surface-raised border border-border rounded-card`}
    >
      <div className="px-5 py-4 tablet:px-6 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="m-0 font-body text-base font-bold text-heading">
            Golf score
          </h2>
          <div className="text-sm text-text-secondary">
            Seconds plus strokes for one length. Lower is better.
          </div>
        </div>
        <div className="text-right">
          <div
            className="font-heading text-2xl text-heading"
            style={{ lineHeight: 1.1 }}
          >
            {best.score.toFixed(1)}
          </div>
          <div className="text-xs text-text-secondary">{best.label}</div>
        </div>
      </div>
    </div>
  );
}
