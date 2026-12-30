import type { SkillInsightLevel, SkillInsightSkill } from "@swim-app/shared";

import { CARD, EYEBROW, SECTION_HEADING } from "../cardStyles";
import LevelBar from "../LevelBar";
import { gradeLabel, gradeOfTotal } from "../skillWording";

export interface NextSkill {
  skill: SkillInsightSkill;
  groupName: string;
}

interface WorkingOnNextProps {
  nextSkills: NextSkill[];
  levels: SkillInsightLevel[];
}

export default function WorkingOnNext({ nextSkills, levels }: WorkingOnNextProps) {
  return (
    <section aria-labelledby="overview-next-heading" className="flex flex-col gap-3">
      <h2 id="overview-next-heading" className={SECTION_HEADING}>
        Working on next
      </h2>
      {nextSkills.length === 0 ? (
        <p className={`${CARD} text-sm text-text-secondary`}>
          Every rated skill is Competent or better. Rate another skill group to find what comes next.
        </p>
      ) : (
        <ul className="grid gap-3 tablet:grid-cols-3">
          {nextSkills.map(({ skill, groupName }) => (
            <li key={skill.slug} className={CARD}>
              <p className={EYEBROW}>{groupName}</p>
              <p className="mt-1 text-base font-bold text-heading">{skill.name}</p>
              <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
                <LevelBar grade={skill.currentGrade} levelCount={levels.length} />
                <span className="text-sm font-bold text-text">
                  {gradeOfTotal(skill.currentGrade, levels)}
                </span>
              </p>
              {skill.nextLevel !== null && (
                <p className="mt-3 border-t border-border pt-3 text-sm leading-relaxed text-text-secondary">
                  <b className="text-heading">
                    To reach {gradeLabel(asGrade(skill.nextLevel.level), levels)}:
                  </b>{" "}
                  {skill.nextLevel.text}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function asGrade(level: number): 1 | 2 | 3 | 4 | 5 {
  return level as 1 | 2 | 3 | 4 | 5;
}
