import { useId } from "react";

interface LaneRopeProps {
  // "muted" is for a divider inside a card.
  tone?: "color" | "muted";
}

const FLOATS_PER_COLOR = 4;
const FLOAT_SPACING = 12;
const REPEAT_WIDTH = FLOATS_PER_COLOR * FLOAT_SPACING * 2;

const TONES = {
  color: ["fill-accent/55", "fill-medal-gold/55"],
  muted: ["fill-text-secondary/60", "fill-text-secondary/25"],
} as const;

// Decorative row of lane rope floats that fills the width it is given.
export default function LaneRope({ tone = "color" }: LaneRopeProps) {
  const patternId = useId();
  const [firstFill, secondFill] = TONES[tone];

  return (
    <svg aria-hidden="true" focusable="false" height="8" className="block w-full">
      <defs>
        <pattern id={patternId} width={REPEAT_WIDTH} height="8" patternUnits="userSpaceOnUse">
          {Array.from({ length: FLOATS_PER_COLOR * 2 }, (_, index) => (
            <circle
              key={index}
              cx={FLOAT_SPACING / 2 + index * FLOAT_SPACING}
              cy="4"
              r="4"
              className={index < FLOATS_PER_COLOR ? firstFill : secondFill}
            />
          ))}
        </pattern>
      </defs>
      <rect width="100%" height="8" fill={`url(#${patternId})`} />
    </svg>
  );
}
