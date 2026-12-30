import { compareGrades } from "@swim-app/shared";
import type { SkillInsightLevel } from "@swim-app/shared";

import { CARD } from "../cardStyles";
import { formatDayMonth } from "../helpers";
import { contextLabel, gradeLabel, nameWithinGroup, type SlippedSkill } from "../skillWording";
import SlipTrack from "./SlipTrack";

interface SlipCardProps {
  slipped: SlippedSkill;
  groupName: string;
  levels: SkillInsightLevel[];
}

export default function SlipCard({ slipped, groupName, levels }: SlipCardProps) {
  const { skill, slip } = slipped;
  const oldLevel = gradeLabel(slip.fromGrade, levels);
  const currentLevel = gradeLabel(slip.nowGrade, levels);
  const hasDipped = compareGrades(slip.lowestGrade, slip.nowGrade) === "up";
  return (
    <li className={`${CARD} flex min-w-0 flex-col`}>
      <p className="text-xs font-bold text-text-secondary">{groupName}</p>
      <p className="mt-0.5 text-lg leading-snug font-bold break-words text-heading">
        {nameWithinGroup(skill, groupName)}
      </p>
      <p className="mt-1 text-sm text-text">
        Was {oldLevel}, now <b className="text-danger">{currentLevel}</b>
      </p>
      {hasDipped && (
        <p className="mt-0.5 text-xs text-text-secondary">
          Dipped to {gradeLabel(slip.lowestGrade, levels)} in between, partly back.
        </p>
      )}
      <div className="mt-auto pt-3">
        <SlipTrack fromGrade={slip.fromGrade} nowGrade={slip.nowGrade} levels={levels} />
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-3 text-xs text-text-secondary">
          <span className="rounded-full bg-surface-soft px-2.5 py-1 font-bold text-heading">
            {contextLabel(slip.context)}
          </span>
          <span>
            {oldLevel} {formatDayMonth(slip.fromDate)}, {currentLevel} {formatDayMonth(slip.nowDate)}
          </span>
          <span className="ml-auto">Clears at {oldLevel}</span>
        </p>
      </div>
    </li>
  );
}
