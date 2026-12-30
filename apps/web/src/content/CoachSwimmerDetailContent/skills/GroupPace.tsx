import type { SkillInsightSkill } from "@swim-app/shared";

import { formatChange, skillsByPace } from "./skillViews";

interface GroupPaceProps {
  skills: SkillInsightSkill[];
}

export default function GroupPace({ skills }: GroupPaceProps) {
  const paced = skillsByPace(skills);
  const fastest = Math.max(0, ...paced.map((entry) => entry.pace.levelsPerEvaluation));
  const waitingCount = skills.length - paced.length;

  return (
    <div>
      <p className="mb-4 max-w-3xl text-sm text-text-secondary">
        Levels gained per rated evaluation, fastest first. Fast ones respond to the current drills.
        Slow ones may need a different approach, or are waiting on a skill underneath.
      </p>
      <ul>
        {paced.map(({ skill, pace }) => {
          const share =
            fastest > 0 ? Math.max(0, pace.levelsPerEvaluation / fastest) * 100 : 0;
          return (
            <li
              key={skill.slug}
              className="grid grid-cols-1 items-center gap-x-4 gap-y-1.5 py-2.5 tablet:min-h-11 tablet:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_15rem] tablet:py-0"
            >
              <span className="text-sm font-bold text-heading">{skill.name}</span>
              <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-surface-soft">
                <span
                  className="block h-full rounded-full bg-accent"
                  style={{ width: `${share}%` }}
                />
              </span>
              <span className="text-sm text-text-secondary tabular-nums tablet:text-right">
                <b className="text-heading">{pace.levelsPerEvaluation.toFixed(2)}</b> levels per eval
                · {formatChange(pace.levelsGained)} in {pace.sessionCount} evals
              </span>
            </li>
          );
        })}
      </ul>
      {waitingCount > 0 && (
        <p className="mt-3 text-xs text-text-secondary">
          {waitingCount} {waitingCount === 1 ? "skill needs" : "skills need"} a second rating before
          there is a pace.
        </p>
      )}
    </div>
  );
}
