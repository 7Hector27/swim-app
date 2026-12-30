import type { SkillGrade, SkillInsightsResponse } from "@swim-app/shared";

import { formatDayMonth } from "../helpers";
import { SwimmerIcon } from "../icons";
import { gradeLabel, skillDisplayName } from "../skillWording";

interface SeasonCardProps {
  // "his", "her" or "their".
  possessive: string;
  insights: SkillInsightsResponse;
}

interface Win {
  key: string;
  name: string;
  grade: SkillGrade;
  sessionDate: string;
}

const WIN_LIMIT = 3;

const GRADE_FILL = {
  1: "bg-grade-1 text-grade-1-fg",
  2: "bg-grade-2 text-grade-2-fg",
  3: "bg-grade-3 text-grade-3-fg",
  4: "bg-grade-4 text-grade-4-fg",
  5: "bg-grade-5 text-grade-5-fg",
} as const;
const EYEBROW_ON_SECTION =
  "font-body text-xs font-bold tracking-wider text-text-secondary-on-section uppercase";

// Always navy, in both themes.
export default function SeasonCard({ possessive, insights }: SeasonCardProps) {
  const { evaluations, levels, season } = insights;
  const lastEvaluation = evaluations[evaluations.length - 1];
  const wins = recentWins(insights);
  // The same skills the "moved up" count covers: a start counts by its parts.
  const countedSkills = insights.skills.filter((skill) => !skill.isComposite);
  const buckets = ([1, 2, 3, 4, 5] as const)
    .map((grade) => ({
      grade,
      count: countedSkills.filter((skill) => skill.currentGrade === grade).length,
    }))
    .filter((bucket) => bucket.count > 0);
  const gradedCount = buckets.reduce((total, bucket) => total + bucket.count, 0);

  return (
    <section
      aria-labelledby="overview-season-heading"
      className="grid gap-7 rounded-media border border-divider-section bg-section p-6 text-text-on-section tablet:grid-cols-[minmax(0,1fr)_minmax(0,320px)] tablet:p-8"
    >
      <div>
        <h2 id="overview-season-heading" className={EYEBROW_ON_SECTION}>
          This season
        </h2>
        {season !== null && season.skillsMovedUpCount > 0 ? (
          <p className="mt-2 flex items-center gap-4 font-heading">
            <span className="text-5xl leading-none font-semibold text-accent-on-section tabular-nums">
              {season.skillsMovedUpCount}
            </span>
            <span className="text-xl leading-tight font-semibold">
              {season.skillsMovedUpCount === 1 ? "skill" : "skills"} moved up
              <br />
              since {season.startDateLabel}
            </span>
          </p>
        ) : (
          <p className="mt-2 font-heading text-xl">Progress shows here as new ratings come in.</p>
        )}
        <p className="mt-3 text-sm text-text-secondary-on-section">
          {evaluations.length} {evaluations.length === 1 ? "evaluation" : "evaluations"}
          {lastEvaluation && ` · last graded ${formatDayMonth(lastEvaluation.sessionDate)}`}
        </p>

        {gradedCount > 0 && (
          <>
            <p className="mt-5 text-sm text-text-secondary-on-section">
              {gradedCount === 1
                ? `Where ${possessive} 1 graded skill is now`
                : `Where ${possessive} ${gradedCount} graded skills are now`}
            </p>
            <div aria-hidden="true" className="mt-2 flex h-7 overflow-hidden rounded-full">
              {buckets.map(({ grade, count }) => (
                <span
                  key={grade}
                  className={`${GRADE_FILL[grade]} flex min-w-6 items-center justify-center text-xs font-bold`}
                  style={{ flexGrow: count, flexBasis: 0 }}
                >
                  {count}
                </span>
              ))}
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary-on-section">
              {buckets.map(({ grade, count }) => (
                <li key={grade} className="inline-flex items-center gap-1.5">
                  <i aria-hidden="true" className={`${GRADE_FILL[grade]} h-2.5 w-2.5 rounded-[3px]`} />
                  {gradeLabel(grade, levels)} {count}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {wins.length > 0 && (
        <div className="self-start rounded-card border border-divider-section bg-card p-4 text-text-on-section">
          <h3 className={EYEBROW_ON_SECTION}>Recent wins</h3>
          <ul className="mt-1">
            {wins.map((win) => (
              <li
                key={win.key}
                className="flex items-start gap-3 border-t border-divider-section py-3 first:border-t-0"
              >
                <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-success-on-section/15 text-success-on-section">
                  <SwimmerIcon name="arrowUp" size={14} />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold">{win.name}</p>
                  <p className="text-xs text-text-secondary-on-section">
                    Now {gradeLabel(win.grade, levels)} · {formatDayMonth(win.sessionDate)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// The newest step up of each skill, as long as the skill hasn't dropped since
// and isn't still short of the level it slipped from.
function recentWins({ skills, evaluations }: SkillInsightsResponse): Win[] {
  const order = new Map(evaluations.map((evaluation, index) => [evaluation.sessionId, index]));
  return skills
    .filter((skill) => !skill.isComposite && skill.status?.kind !== "slipped")
    .flatMap((skill) => {
      const moves = skill.sessions.filter(
        (session) => session.change === "up" || session.change === "slipped",
      );
      const newest = moves[moves.length - 1];
      return newest?.change === "up" && newest.grade === skill.currentGrade
        ? [
            {
              key: skill.slug,
              name: skillDisplayName(skill),
              grade: newest.grade,
              sessionDate: newest.sessionDate,
              position: order.get(newest.sessionId) ?? 0,
            },
          ]
        : [];
    })
    .sort((winA, winB) => winB.position - winA.position)
    .slice(0, WIN_LIMIT);
}
