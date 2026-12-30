import { useId } from "react";
import { gradeRank } from "@swim-app/shared";
import type { SkillGrade, SkillInsightLevel } from "@swim-app/shared";

interface SlipTrackProps {
  fromGrade: SkillGrade;
  nowGrade: SkillGrade;
  levels: SkillInsightLevel[];
}

const WIDTH = 340;
const HEIGHT = 50;
const EDGE = 14;
const LINE_Y = 36;
const CURRENT_DOT_RADIUS = 11;
const ARROW_SIZE = 7;
// How far from straight down the arrow comes in, in radians (30 degrees).
const ARROW_TILT = Math.PI / 6;

// Decorative: the levels are written out above it. A grade below the scale (not
// legal, no concept) has no dot, so its arrow runs to the start of the line.
export default function SlipTrack({ fromGrade, nowGrade, levels }: SlipTrackProps) {
  const arrowheadId = useId();
  const from = gradeRank(fromGrade) ?? 0;
  const now = gradeRank(nowGrade) ?? 0;
  const fromX = positionOf(from);
  const targetX = now === 0 ? 4 : positionOf(now);
  const targetRadius = now === 0 ? 15 : CURRENT_DOT_RADIUS;
  // A very short drop has no room to lean.
  const tilt = ARROW_TILT * Math.min((fromX - targetX) / (positionOf(2) - EDGE), 1);

  return (
    <div aria-hidden="true" className="max-w-sm">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block w-full" fill="none">
        <line
          x1={EDGE}
          x2={WIDTH - EDGE}
          y1={LINE_Y}
          y2={LINE_Y}
          strokeWidth="4"
          className="stroke-surface-soft"
        />
        {now > 1 && (
          <line
            x1={EDGE}
            x2={positionOf(now)}
            y1={LINE_Y}
            y2={LINE_Y}
            strokeWidth="4"
            className="stroke-accent"
          />
        )}
        {levels.map(({ level }) => renderDot(level))}
        <defs>
          <marker
            id={arrowheadId}
            viewBox="0 0 10 10"
            refX="0"
            refY="5"
            markerWidth={ARROW_SIZE}
            markerHeight={ARROW_SIZE}
            markerUnits="userSpaceOnUse"
            orient="auto-start-reverse"
          >
            <path d="M0 0 L10 5 L0 10 Z" className="fill-danger" />
          </marker>
        </defs>
        {/* Drawn from the arrowhead back, so the first dash always meets it. */}
        <path
          data-slip-arrow
          d={`M${pointAbove(targetX, targetRadius + ARROW_SIZE, tilt)} C${pointAbove(targetX, 38, tilt)} ${pointAbove(fromX, 38, -tilt)} ${pointAbove(fromX, 14, -tilt)}`}
          strokeWidth="2"
          strokeDasharray="4 3"
          markerStart={`url(#${arrowheadId})`}
          className="stroke-danger"
        />
      </svg>
      <p className="mt-1 flex justify-between text-xs text-text-secondary">
        <span>{levels[0]?.label}</span>
        <span>{levels[levels.length - 1]?.label}</span>
      </p>
    </div>
  );

  function positionOf(level: number): number {
    return EDGE + ((level - 1) * (WIDTH - EDGE * 2)) / (levels.length - 1);
  }

  // A point at a distance from a dot's center, leaning right of straight up.
  function pointAbove(centerX: number, distance: number, lean: number): string {
    const x = centerX + distance * Math.sin(lean);
    const y = LINE_Y - distance * Math.cos(lean);
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  }

  function renderDot(level: number) {
    const centerX = positionOf(level);
    if (level === now) {
      return (
        <g key={level} data-dot="current">
          <circle cx={centerX} cy={LINE_Y} r={CURRENT_DOT_RADIUS} className="fill-danger" />
          <text
            x={centerX}
            y={LINE_Y + 4}
            textAnchor="middle"
            className="fill-button-danger-text font-heading text-xs font-semibold lining-nums"
          >
            {level}
          </text>
        </g>
      );
    }
    if (level === from) {
      return (
        <circle
          key={level}
          data-dot="previous"
          cx={centerX}
          cy={LINE_Y}
          r="9"
          strokeWidth="2"
          strokeDasharray="3 2.65"
          className="fill-surface-raised stroke-danger"
        />
      );
    }
    return (
      <circle
        key={level}
        data-dot={level < now ? "reached" : "ahead"}
        cx={centerX}
        cy={LINE_Y}
        r="7"
        className={level < now ? "fill-accent" : "fill-surface-soft"}
      />
    );
  }
}
