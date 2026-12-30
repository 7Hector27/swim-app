import { chartScale, showsDateLabel } from "./chartScale";

export interface ChartPoint {
  key: string;
  date: string;
  value: number;
  description: string;
  // Written next to the dot.
  label?: string;
  tone?: "best" | "latest";
}

export interface ChartLine {
  value: number;
  label: string;
  tone: "next" | "current" | "middle";
}

interface ValueChartProps {
  description: string;
  // Oldest first, at least one.
  points: ChartPoint[];
  formatTick: (value: number, step: number) => string;
  lines?: ChartLine[];
  band?: { from: number; to: number };
}

const TOP = 26;
const PLOT_HEIGHT = 170;
const HEIGHT = TOP + PLOT_HEIGHT + 28;
const LEFT_PERCENT = 3;
const RIGHT_PERCENT = 97;
const MAX_LABELS = 6;
const MAX_LABELS_PHONE = 4;

const LINE_STROKE: Record<ChartLine["tone"], string> = {
  next: "stroke-cut stroke-[2.5]",
  current: "stroke-cut stroke-1",
  middle: "stroke-text-secondary stroke-1",
};

// The next cut sits above its line and the current one below, so the two
// labels never meet however close the cuts are.
const LINE_LABEL: Record<ChartLine["tone"], string> = {
  next: "-translate-y-full -mt-0.5 bg-cut-text text-on-accent",
  current: "mt-0.5 border border-cut bg-surface-raised text-cut-text",
  middle: "mt-0.5 text-text-secondary",
};

// Positions are percentages across and pixels down, so text keeps its size at
// any width.
export default function ValueChart({
  description,
  points,
  formatTick,
  lines = [],
  band,
}: ValueChartProps) {
  const scale = chartScale([
    ...points.map((point) => point.value),
    ...lines.map((line) => line.value),
    ...(band ? [band.from, band.to] : []),
  ]);
  const yFor = (value: number) =>
    TOP + ((value - scale.min) / (scale.max - scale.min)) * PLOT_HEIGHT;
  const xFor = (index: number) =>
    points.length === 1
      ? 50
      : LEFT_PERCENT + (index / (points.length - 1)) * (RIGHT_PERCENT - LEFT_PERCENT);
  const path = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${xFor(index)},${yFor(point.value)}`)
    .join(" ");
  const bottom = TOP + PLOT_HEIGHT;

  return (
    <div className="relative mr-1 ml-11">
      <svg
        role="img"
        aria-label={description}
        width="100%"
        height={HEIGHT}
        className="block overflow-visible"
      >
        {band && (
          <rect
            x="0"
            width="100%"
            y={yFor(band.from)}
            height={yFor(band.to) - yFor(band.from)}
            className="fill-accent/10"
          />
        )}
        {scale.ticks.map((tick) => (
          <g key={tick}>
            <line x1="0" x2="100%" y1={yFor(tick)} y2={yFor(tick)} className="stroke-border" />
            <text
              x="-8"
              y={yFor(tick) + 4}
              textAnchor="end"
              className="fill-text-secondary text-xs tabular-nums"
            >
              {formatTick(tick, scale.step)}
            </text>
          </g>
        ))}
        {lines.map((line) => (
          <line
            key={line.label}
            x1="0"
            x2="100%"
            y1={yFor(line.value)}
            y2={yFor(line.value)}
            className={LINE_STROKE[line.tone]}
            {...(line.tone !== "current" && { strokeDasharray: "6 5" })}
          />
        ))}
        {points.length > 1 && (
          <svg
            viewBox={`0 0 100 ${HEIGHT}`}
            preserveAspectRatio="none"
            width="100%"
            height={HEIGHT}
          >
            <path
              d={`${path} L${xFor(points.length - 1)},${bottom} L${xFor(0)},${bottom} Z`}
              className="fill-accent/10"
            />
            <path
              d={path}
              vectorEffect="non-scaling-stroke"
              strokeWidth="2"
              strokeLinejoin="round"
              className="fill-none stroke-accent"
            />
          </svg>
        )}
        {points.map((point, index) => (
          <circle
            key={point.key}
            cx={`${xFor(index)}%`}
            cy={yFor(point.value)}
            r={point.tone ? 5.5 : 4}
            strokeWidth="2"
            className={
              point.tone === "best"
                ? "fill-pb stroke-pb"
                : point.tone === "latest"
                  ? "fill-accent stroke-accent"
                  : "fill-surface-raised stroke-accent"
            }
          >
            <title>{point.description}</title>
          </circle>
        ))}
        {points.map((point, index) =>
          showsDateLabel(index, points.length, MAX_LABELS) ? (
            <text
              key={point.key}
              x={`${xFor(index)}%`}
              y={HEIGHT - 6}
              textAnchor={index > 0 && index === points.length - 1 ? "end" : "middle"}
              className={`fill-text-secondary text-xs ${showsDateLabel(index, points.length, MAX_LABELS_PHONE) ? "" : "hidden tablet:block"}`}
            >
              {point.date}
            </text>
          ) : null,
        )}
      </svg>
      {lines.map((line) => (
        <span
          key={line.label}
          aria-hidden="true"
          className={`${LINE_LABEL[line.tone]} absolute left-1.5 rounded-md px-2 py-0.5 text-xs font-bold whitespace-nowrap`}
          style={{ top: yFor(line.value) }}
        >
          {line.label}
        </span>
      ))}
      {points.map((point, index) =>
        point.label === undefined ? null : (
          <span
            key={point.key}
            aria-hidden="true"
            className={`absolute -mt-2.5 rounded-sm bg-surface-raised px-1 text-xs font-bold whitespace-nowrap text-heading ${index > 0 ? "-ml-2.5 -translate-x-full" : "ml-2.5"}`}
            style={{ top: yFor(point.value), left: `${xFor(index)}%` }}
          >
            {point.label}
          </span>
        ),
      )}
    </div>
  );
}
