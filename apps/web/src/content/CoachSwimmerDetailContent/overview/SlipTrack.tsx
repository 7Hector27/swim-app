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

// Decorative: the levels are written out above it. A grade below the scale (not
// legal, no concept) has no dot, so its arrow runs to the start of the line.
export default function SlipTrack({ fromGrade, nowGrade, levels }: SlipTrackProps) {
  const from = gradeRank(fromGrade) ?? 0;
  const now = gradeRank(nowGrade) ?? 0;
  const arrowEnd = now === 0 ? 0 : positionOf(now) + 7;
  const arrowTop = LINE_Y - 15;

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
        <path
          d={`M${positionOf(from)} ${LINE_Y - 14} Q${(positionOf(from) + arrowEnd) / 2} ${LINE_Y - 35} ${arrowEnd} ${arrowTop}`}
          strokeWidth="2"
          strokeDasharray="4 3"
          className="stroke-danger"
        />
        <path
          d={`M${arrowEnd - 6} ${arrowTop - 5} L${arrowEnd} ${arrowTop} L${arrowEnd + 4} ${arrowTop - 8}`}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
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

  function renderDot(level: number) {
    const centerX = positionOf(level);
    if (level === now) {
      return (
        <g key={level} data-dot="current">
          <circle cx={centerX} cy={LINE_Y} r="11" className="fill-danger" />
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
