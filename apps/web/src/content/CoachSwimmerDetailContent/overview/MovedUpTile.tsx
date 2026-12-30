import type { SkillGrade, SkillInsightLevel } from "@swim-app/shared";

import { gradeLabel } from "../skillWording";

interface MovedUpTileProps {
  skillName: string;
  fromGrade: SkillGrade;
  toGrade: SkillGrade;
  levels: SkillInsightLevel[];
}

type Step = "before" | "gained" | "empty";

const STEP_COLOR: Record<Step, string> = {
  before: "bg-text-on-section",
  gained: "bg-accent-on-section",
  empty: "bg-divider-section",
};

function levelNumber(grade: SkillGrade): number {
  return typeof grade === "number" ? grade : 0;
}

export default function MovedUpTile({ skillName, fromGrade, toGrade, levels }: MovedUpTileProps) {
  return (
    <li className="flex min-w-0 flex-col rounded-xl border border-divider-section p-4">
      <p className="text-sm font-bold break-words text-text-on-section">{skillName}</p>
      <p className="mt-0.5 mb-3 text-xs text-text-secondary-on-section">
        {gradeLabel(fromGrade, levels)}{" "}
        <b className="text-accent-on-section">to {gradeLabel(toGrade, levels)}</b>
      </p>
      <span aria-hidden="true" className="mt-auto flex gap-1">
        {levels.map(({ level }) => (
          <span
            key={level}
            data-step={stepFor(level)}
            className={`${STEP_COLOR[stepFor(level)]} h-1.5 flex-1 rounded-full`}
          />
        ))}
      </span>
    </li>
  );

  function stepFor(level: number): Step {
    if (level <= levelNumber(fromGrade)) return "before";
    return level <= levelNumber(toGrade) ? "gained" : "empty";
  }
}
