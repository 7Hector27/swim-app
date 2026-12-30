import type { SkillInsightLevel, SkillInsightSkill } from "@swim-app/shared";

import { gradeLabel } from "../skillWording";
import LevelLineChart from "./LevelLineChart";
import { changeSinceFirst, formatChange, shortGrade } from "./skillViews";

interface GroupTrendsProps {
  skills: SkillInsightSkill[];
  levels: SkillInsightLevel[];
}

export default function GroupTrends({ skills, levels }: GroupTrendsProps) {
  return (
    <div>
      <ul className="grid grid-cols-1 gap-3 tablet:grid-cols-3 desktop:grid-cols-4">
        {skills.map((skill) => {
          const change = changeSinceFirst(skill);
          return (
            <li key={skill.slug} className="min-w-0 rounded-xl border border-border p-3.5">
              <p className="flex items-start justify-between gap-2 text-sm font-bold text-heading">
                <span className="min-w-0">{skill.name}</span>
                <span className="tabular-nums">{shortGrade(skill.currentGrade)}</span>
              </p>
              <p className="mt-0.5 mb-2 text-xs text-text-secondary">
                {gradeLabel(skill.currentGrade, levels)}
                {change === null ? " · 1 rating" : ` · ${formatChange(change)} since first`}
              </p>
              <LevelLineChart
                compact
                skillName={skill.name}
                sessions={skill.sessions}
                levels={levels}
              />
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-xs text-text-secondary">
        Red dot: level dropped since the last rating in the same context
      </p>
    </div>
  );
}
