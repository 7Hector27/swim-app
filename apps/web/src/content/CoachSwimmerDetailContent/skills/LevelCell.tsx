import type { SkillGrade, SkillInsightLevel, SkillInsightSession } from "@swim-app/shared";

import { formatDayMonth } from "../helpers";
import { contextLabel, gradeLabel } from "../skillWording";
import { shortGrade } from "./skillViews";

interface LevelCellProps {
  // Undefined when the skill wasn't rated in this evaluation.
  session: SkillInsightSession | undefined;
  levels: SkillInsightLevel[];
}

const LEVEL_FILL = {
  1: "bg-grade-1 text-grade-1-fg",
  2: "bg-grade-2 text-grade-2-fg",
  3: "bg-grade-3 text-grade-3-fg",
  4: "bg-grade-4 text-grade-4-fg",
  5: "bg-grade-5 text-grade-5-fg",
} as const;

export function levelFill(grade: SkillGrade): string {
  return typeof grade === "number"
    ? LEVEL_FILL[grade]
    : "border border-dashed border-text-secondary text-text";
}

export default function LevelCell({ session, levels }: LevelCellProps) {
  if (session === undefined) {
    return (
      <span className="block h-7 rounded-md border border-dashed border-border">
        <span className="sr-only">Not rated</span>
      </span>
    );
  }
  const dropped = session.change === "slipped";
  const description = `${gradeLabel(session.grade, levels)}, ${contextLabel(session.context).toLowerCase()} on ${formatDayMonth(session.sessionDate)}${dropped ? ", level dropped" : ""}`;
  return (
    <span
      title={description}
      className={`${levelFill(session.grade)} flex h-7 items-center justify-center rounded-md text-xs font-bold tabular-nums ${dropped ? "outline-2 outline-danger" : ""}`}
    >
      <span aria-hidden="true">{shortGrade(session.grade)}</span>
      <span className="sr-only">{description}</span>
    </span>
  );
}
