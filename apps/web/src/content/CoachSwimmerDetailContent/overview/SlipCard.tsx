import type { SkillInsightLevel } from "@swim-app/shared";

import { CARD } from "../cardStyles";
import { formatDayMonth } from "../helpers";
import { contextLabel, gradeLabel, skillDisplayName, type SlippedSkill } from "../skillWording";
import SlipTrack from "./SlipTrack";

interface SlipCardProps {
  slipped: SlippedSkill;
  groupName: string;
  levels: SkillInsightLevel[];
}

export default function SlipCard({ slipped, groupName, levels }: SlipCardProps) {
  const { skill, slip } = slipped;
  const oldLevel = gradeLabel(slip.fromGrade, levels);
  return (
    <li className={`${CARD} flex min-w-0 flex-col`}>
      <p className="text-xs font-bold text-text-secondary">{groupName}</p>
      <p className="mt-0.5 text-lg leading-snug font-bold break-words text-heading">
        {skillDisplayName(skill)}
      </p>
      <p className="mt-1 mb-3 text-sm text-text">
        Stepped back from {oldLevel} to{" "}
        <b className="text-danger">{gradeLabel(slip.toGrade, levels)}</b>
        {/* Partly recovered: the track shows where the skill is now. */}
        {slip.nowGrade !== slip.toGrade && `, now ${gradeLabel(slip.nowGrade, levels)}`}
      </p>
      <div className="mt-auto">
        <SlipTrack fromGrade={slip.fromGrade} nowGrade={slip.nowGrade} levels={levels} />
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-3 text-xs text-text-secondary">
          <span className="rounded-full bg-surface-soft px-2.5 py-1 font-bold text-heading">
            {contextLabel(slip.context)}
          </span>
          <span>
            {formatDayMonth(slip.fromDate)} to {formatDayMonth(slip.toDate)}
          </span>
          <span className="ml-auto">Clears at {oldLevel}</span>
        </p>
      </div>
    </li>
  );
}
