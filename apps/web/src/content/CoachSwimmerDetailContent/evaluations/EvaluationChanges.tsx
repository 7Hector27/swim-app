import Link from "next/link";
import type { SkillChange, SkillGrade, SkillInsightLevel, SkillInsightSession } from "@swim-app/shared";

import { EYEBROW, TEXT_LINK } from "../cardStyles";
import { formatDayMonth } from "../helpers";
import SwimmerIcon from "../SwimmerIcon";
import { levelFill } from "../skills/LevelCell";
import { shortGrade } from "../skills/skillViews";
import { gradeLabel, skillDisplayName } from "../skillWording";
import { changeWord, comparedWithDate, type RatedSkill } from "./evaluationViews";

interface EvaluationChangesProps {
  ratings: RatedSkill[];
  levels: SkillInsightLevel[];
  editHref: string;
}

const CHANGE_TONE: Record<SkillChange, string> = {
  up: "text-success",
  slipped: "text-danger",
  same: "text-text-secondary",
  new: "text-text-secondary",
};

// Coach-only: shows fault tags and rating notes.
export default function EvaluationChanges({ ratings, levels, editHref }: EvaluationChangesProps) {
  const sinceDate = comparedWithDate(ratings);
  const isAllNew = ratings.every(({ session }) => session.change === "new");

  return (
    <div className="mt-3 rounded-card bg-surface-soft p-4 tablet:px-5">
      <p className={EYEBROW}>
        {isAllNew ? "Ratings" : `What changed${sinceDate === null ? "" : ` since ${formatDayMonth(sinceDate)}`}`}
      </p>
      <ul className="mt-1">
        {ratings.map(({ skill, session }) => {
          const details = ratingDetails(session, levels);
          return (
            <li
              key={skill.slug}
              className="grid grid-cols-[minmax(0,1fr)_auto_5rem] items-center gap-x-3 border-b border-border py-2 text-sm last:border-b-0 tablet:grid-cols-[minmax(0,1.4fr)_5rem_6rem_minmax(0,1.4fr)]"
            >
              <span className="font-bold text-heading">{skillDisplayName(skill)}</span>
              <span className="flex items-center justify-end gap-1.5 tablet:justify-start">
                {session.change !== "new" && (
                  <>
                    <LevelSquare grade={session.previousGrade} levels={levels} />
                    <span aria-hidden="true" className="text-text-secondary">
                      →
                    </span>
                    <span className="sr-only">to</span>
                  </>
                )}
                <LevelSquare grade={session.grade} levels={levels} />
              </span>
              <span
                className={`${CHANGE_TONE[session.change]} text-right font-bold tablet:text-left`}
              >
                {changeWord(session)}
              </span>
              {details.length > 0 && (
                <span className="col-span-full text-text-secondary tablet:col-span-1">
                  {details.join(" · ")}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <Link href={editHref} className={TEXT_LINK}>
        Open full evaluation
        <SwimmerIcon name="chevronRight" size={14} />
      </Link>
    </div>
  );
}

function ratingDetails(session: SkillInsightSession, levels: SkillInsightLevel[]): string[] {
  const { correction, faultTags, notes } = session;
  const corrected =
    correction === null
      ? []
      : [
          `Corrected ${formatDayMonth(correction.correctedOn)}, was ${gradeLabel(correction.previousGrade, levels)}`,
        ];
  return [...corrected, ...(faultTags.length > 0 ? [faultTags.join(", ")] : []), ...notes];
}

function LevelSquare({ grade, levels }: { grade: SkillGrade; levels: SkillInsightLevel[] }) {
  return (
    <span
      title={gradeLabel(grade, levels)}
      className={`${levelFill(grade)} flex h-7 w-7 flex-none items-center justify-center rounded-md text-xs font-bold`}
    >
      <span aria-hidden="true">{shortGrade(grade)}</span>
      <span className="sr-only">{gradeLabel(grade, levels)}</span>
    </span>
  );
}
