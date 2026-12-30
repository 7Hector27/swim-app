import { gradeRank, type SkillInsightLevel, type SkillInsightSession } from "@swim-app/shared";

import { formatAxisDate, formatDayMonth } from "../helpers";
import { contextInitial, gradeLabel } from "../skillWording";

interface LevelLineChartProps {
  skillName: string;
  sessions: SkillInsightSession[];
  levels: SkillInsightLevel[];
  // The small version drops the dates and all but the end levels.
  compact?: boolean;
}

const MAX_DATE_LABELS = 6;
const LEFT_PERCENT = 7;
const RIGHT_PERCENT = 94;

// Drawn in percentages across and pixels down, so the text keeps its size at
// any width.
export default function LevelLineChart({
  skillName,
  sessions,
  levels,
  compact = false,
}: LevelLineChartProps) {
  const topLevel = levels.length;
  const top = 10;
  const plotHeight = compact ? 52 : 110;
  const height = top + plotHeight + (compact ? 10 : 28);
  const ranks = sessions.map((session) => gradeRank(session.grade) ?? 0);
  const bottomLevel = ranks.includes(0) ? 0 : 1;
  const yFor = (level: number) =>
    top + ((topLevel - level) / (topLevel - bottomLevel)) * plotHeight;
  const xFor = (index: number) =>
    sessions.length === 1
      ? (LEFT_PERCENT + RIGHT_PERCENT) / 2
      : LEFT_PERCENT + (index / (sessions.length - 1)) * (RIGHT_PERCENT - LEFT_PERCENT);
  const gridLevels = compact
    ? [1, Math.ceil(topLevel / 2), topLevel]
    : levels.map((level) => level.level);
  const labelStep = Math.ceil(sessions.length / MAX_DATE_LABELS);
  const description = sessions
    .map((session) => `${formatDayMonth(session.sessionDate)} ${gradeLabel(session.grade, levels)}`)
    .join(", ");

  return (
    <svg
      role="img"
      aria-label={`${skillName} over time: ${description}`}
      width="100%"
      height={height}
      className="block overflow-visible"
    >
      {gridLevels.map((level) => (
        <g key={level}>
          <line
            x1={`${LEFT_PERCENT}%`}
            x2={`${RIGHT_PERCENT}%`}
            y1={yFor(level)}
            y2={yFor(level)}
            className="stroke-border"
          />
          <text x="0" y={yFor(level) + 4} className="fill-text-secondary text-xs">
            {level}
          </text>
        </g>
      ))}
      {sessions.slice(1).map((session, index) => (
        <line
          key={session.sessionId}
          x1={`${xFor(index)}%`}
          y1={yFor(ranks[index]!)}
          x2={`${xFor(index + 1)}%`}
          y2={yFor(ranks[index + 1]!)}
          className="stroke-accent"
          strokeWidth="2"
          strokeLinecap="round"
        />
      ))}
      {sessions.map((session, index) => (
        <circle
          key={session.sessionId}
          cx={`${xFor(index)}%`}
          cy={yFor(ranks[index]!)}
          r={compact ? 2.5 : 3.5}
          className={session.change === "slipped" ? "fill-danger" : "fill-accent"}
        />
      ))}
      {!compact &&
        sessions.map((session, index) => {
          const fromEnd = sessions.length - 1 - index;
          if (fromEnd % labelStep !== 0) return null;
          // Every second label drops out on a phone.
          const phoneClass = (fromEnd / labelStep) % 2 === 0 ? "" : "hidden tablet:block";
          return (
            <text
              key={session.sessionId}
              x={`${xFor(index)}%`}
              y={height - 4}
              textAnchor="middle"
              className={`${phoneClass} fill-text-secondary text-xs`}
            >
              {formatAxisDate(session.sessionDate)} {contextInitial(session.context)}
            </text>
          );
        })}
    </svg>
  );
}
