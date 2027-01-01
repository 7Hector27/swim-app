import type { StartProgress } from "@swim-app/shared";

import { skillGradeLabel, toSkillGrade } from "./helpers";

interface StartDrawingProps {
  components: StartProgress["components"];
}

const WIDTH = 720;
const FIRST_X = 62;
const LAST_X = 658;
const WATER_Y = 142;
const NAME_Y = 172;
const LINE_HEIGHT = 15;
const MAX_LINE_LENGTH = 15;
const ARC_STEPS = 24;

// The dive's height at a point from 0 (the block) to 1 (the water).
function diveHeight(progress: number): number {
  return 58 - 140 * progress + 202 * progress * progress;
}

function partX(index: number, partCount: number): number {
  return partCount === 1
    ? (FIRST_X + LAST_X) / 2
    : FIRST_X + ((LAST_X - FIRST_X) * index) / (partCount - 1);
}

// Breaks a part's name into lines short enough to sit under its circle.
export function wrapPartName(name: string): string[] {
  const lines: string[] = [];
  for (const word of name.split(" ")) {
    const current = lines[lines.length - 1];
    if (current !== undefined && `${current} ${word}`.length <= MAX_LINE_LENGTH) {
      lines[lines.length - 1] = `${current} ${word}`;
    } else {
      lines.push(word);
    }
  }
  return lines;
}

// Every part of a start with its grade: a plain list on a phone, and the dive
// drawn out with the same parts from tablet up, where its text has room.
export default function StartDrawing({ components }: StartDrawingProps) {
  const parts = components.map((component) => {
    const grade = toSkillGrade(component.current);
    return {
      slug: component.slug,
      name: component.name,
      lines: wrapPartName(component.name),
      number: typeof grade === "number" ? String(grade) : "–",
      label: skillGradeLabel(grade),
    };
  });
  const lineCount = Math.max(1, ...parts.map((part) => part.lines.length));
  const levelY = NAME_Y + lineCount * LINE_HEIGHT + 2;
  const arcPath = Array.from({ length: ARC_STEPS + 1 }, (_step, index) => {
    const progress = index / ARC_STEPS;
    const x = FIRST_X + (LAST_X - FIRST_X) * progress;
    return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${diveHeight(progress).toFixed(1)}`;
  }).join(" ");

  return (
    <>
      <ul className="m-0 p-0 list-none tablet:hidden">
        {parts.map((part) => (
          <li
            key={part.slug}
            className="flex items-center gap-3 border-t border-divider-section py-2.5"
          >
            <span
              aria-hidden="true"
              className="flex h-9 w-9 flex-none items-center justify-center rounded-full border-2 border-accent-on-section bg-card font-bold text-text-on-section"
            >
              {part.number}
            </span>
            <span className="min-w-0 flex-1 text-sm font-bold">{part.name}</span>
            <span className="flex-none text-sm text-text-secondary-on-section">{part.label}</span>
          </li>
        ))}
      </ul>

      <svg
        viewBox={`0 0 ${WIDTH} ${levelY + 10}`}
        role="img"
        aria-label={`Start parts, each graded 1 to 5. ${parts
          .map((part) => `${part.name}: ${part.label}`)
          .join(", ")}.`}
        className="mx-auto hidden w-full max-w-[800px] tablet:block"
      >
        <rect x="14" y="72" width="48" height={WATER_Y - 72} rx="6" fill="var(--color-card)" />
        <line
          x1="62"
          y1={WATER_Y}
          x2={WIDTH - 10}
          y2={WATER_Y}
          stroke="var(--color-divider-section)"
          strokeWidth="2"
        />
        <path
          d={arcPath}
          fill="none"
          stroke="var(--color-text-secondary-on-section)"
          strokeWidth="2"
          strokeDasharray="5 7"
        />
        {parts.map((part, index) => {
          const x = partX(index, parts.length);
          const y = diveHeight((x - FIRST_X) / (LAST_X - FIRST_X));
          return (
            <g key={part.slug} textAnchor="middle" fontFamily="Figtree, system-ui">
              <circle
                cx={x}
                cy={y}
                r={17}
                fill="var(--color-card)"
                stroke="var(--color-accent-on-section)"
                strokeWidth="2.5"
              />
              <text
                x={x}
                y={y + 6}
                fontSize="16"
                fontWeight="700"
                fill="var(--color-text-on-section)"
              >
                {part.number}
              </text>
              {part.lines.map((line, lineIndex) => (
                <text
                  key={line}
                  x={x}
                  y={NAME_Y + lineIndex * LINE_HEIGHT}
                  fontSize="13"
                  fontWeight="700"
                  fill="var(--color-text-on-section)"
                >
                  {line}
                </text>
              ))}
              <text
                x={x}
                y={levelY}
                fontSize="13"
                fill="var(--color-text-secondary-on-section)"
              >
                {part.label}
              </text>
            </g>
          );
        })}
      </svg>
    </>
  );
}
