import type { SkillInsightSession, SkillInsightSkill } from "@swim-app/shared";

import { formatMeasurement } from "./skillViews";

type Measurement = NonNullable<SkillInsightSession["measurement"]>;

interface MeasuredTrendProps {
  partName: string;
  // Oldest first, at least one.
  measurements: Measurement[];
  direction: SkillInsightSkill["measurementDirection"];
}

const HEIGHT = 32;
const PADDING = 5;

// Up always means better, so a falling reaction time climbs.
export default function MeasuredTrend({ partName, measurements, direction }: MeasuredTrendProps) {
  const latest = measurements[measurements.length - 1]!;
  const values = measurements.map((measurement) => measurement.value);
  const lowest = Math.min(...values);
  const spread = Math.max(...values) - lowest;
  const points = values.map((value, index) => {
    const share = spread === 0 ? 0.5 : (value - lowest) / spread;
    const better = direction === "lower_better" ? 1 - share : share;
    return {
      x: 4 + (index / Math.max(values.length - 1, 1)) * 92,
      y: HEIGHT - PADDING - better * (HEIGHT - PADDING * 2),
    };
  });
  return (
    <span className="flex items-center justify-end gap-3">
      {points.length > 1 && (
        <svg
          role="img"
          aria-label={`${partName}: ${measurements.map(formatMeasurement).join(", ")}`}
          width="100%"
          height={HEIGHT}
          className="min-w-0 flex-1 text-accent"
        >
          {points.slice(1).map((point, index) => (
            <line
              key={index}
              x1={`${points[index]!.x}%`}
              y1={points[index]!.y}
              x2={`${point.x}%`}
              y2={point.y}
              stroke="currentColor"
              strokeWidth="1.5"
            />
          ))}
          {points.map((point, index) => (
            <circle key={index} cx={`${point.x}%`} cy={point.y} r="2.5" fill="currentColor" />
          ))}
        </svg>
      )}
      <span className="flex-none text-right">
        <span className="block text-sm font-bold text-heading">{formatMeasurement(latest)}</span>
        {direction !== null && (
          <span className="block text-xs text-text-secondary">
            {direction === "lower_better" ? "lower is better" : "higher is better"}
          </span>
        )}
      </span>
    </span>
  );
}
