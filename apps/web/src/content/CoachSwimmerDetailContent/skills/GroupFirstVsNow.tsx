import { gradeRank, type SkillInsightLevel, type SkillInsightSkill } from "@swim-app/shared";

import { gradeLabel } from "../skillWording";
import { changeSinceFirst, changeTone, formatChange, latestSession } from "./skillViews";

interface GroupFirstVsNowProps {
  skills: SkillInsightSkill[];
  levels: SkillInsightLevel[];
}

const ROW =
  "grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_3.5rem] items-center gap-4 tablet:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_4rem]";

export default function GroupFirstVsNow({ skills, levels }: GroupFirstVsNowProps) {
  // Not legal and no concept sit at the left edge with level 1.
  const position = (rank: number) => ((Math.max(rank, 1) - 1) / (levels.length - 1)) * 100;

  return (
    <div>
      <div aria-hidden="true" className={`${ROW} text-xs font-bold text-text-secondary`}>
        <span className="uppercase">Skill</span>
        <span className="flex justify-between">
          {levels.map((level) => (
            <span key={level.level}>{level.level}</span>
          ))}
        </span>
        <span className="text-right uppercase">Change</span>
      </div>
      <ul>
        {skills.map((skill) => {
          const firstGrade = skill.sessions[0]!.grade;
          const latestGrade = latestSession(skill)!.grade;
          const change = changeSinceFirst(skill) ?? 0;
          const first = position(gradeRank(firstGrade) ?? 0);
          const latest = position(gradeRank(latestGrade) ?? 0);
          const tone = changeTone(change);
          return (
            <li key={skill.slug} className={`${ROW} min-h-11`}>
              <span className="text-sm font-bold text-heading">{skill.name}</span>
              <span className={`${tone} relative mx-1.5 h-4`}>
                <span className="sr-only">
                  {gradeLabel(firstGrade, levels)} at first, {gradeLabel(latestGrade, levels)} now
                </span>
                <span className="absolute inset-x-0 top-1/2 border-t border-dashed border-border" />
                <span
                  className="absolute top-1/2 h-1 -translate-y-1/2 bg-current"
                  style={{
                    left: `${Math.min(first, latest)}%`,
                    width: `${Math.abs(latest - first)}%`,
                  }}
                />
                <span
                  className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-current bg-surface-raised"
                  style={{ left: `${first}%` }}
                />
                <span
                  className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current"
                  style={{ left: `${latest}%` }}
                />
              </span>
              <span className={`${tone} text-right text-sm font-bold tabular-nums`}>
                {skill.sessions.length < 2 ? "1 rating" : formatChange(change)}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-4 flex flex-wrap gap-x-4 text-xs text-text-secondary">
        <span>Hollow dot: first rating</span>
        <span>Solid dot: latest</span>
      </p>
    </div>
  );
}
