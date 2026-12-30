import type { SkillGrade, SkillInsightsResponse } from "@swim-app/shared";

import { formatDayMonth } from "../helpers";
import SwimmerIcon from "../SwimmerIcon";
import { gradeLabel, skillDisplayName } from "../skillWording";

interface SeasonCardProps {
  firstName: string;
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
  not_legal: "bg-divider-section text-text-on-section",
  1: "bg-grade-1 text-grade-1-fg",
  2: "bg-grade-2 text-grade-2-fg",
  3: "bg-grade-3 text-grade-3-fg",
  4: "bg-grade-4 text-grade-4-fg",
  5: "bg-grade-5 text-grade-5-fg",
} as const;

function gradeFill(grade: SkillGrade): string {
  return grade === null || grade === "no_concept" ? "" : GRADE_FILL[grade];
}

const EYEBROW_ON_SECTION =
  "font-body text-xs font-bold tracking-wider text-text-secondary-on-section uppercase";

// Always navy, in both themes.
export default function SeasonCard({ firstName, insights }: SeasonCardProps) {
  const { evaluations, levels, levelCounts, ratedSkillCount, season } = insights;
  const lastEvaluation = evaluations[evaluations.length - 1];
  const wins = recentWins(insights);
  const seasonEvaluationCount = evaluations.filter(
    ({ sessionDate }) => season !== null && sessionDate >= season.startDate,
  ).length;
  const movedUpCount = season?.skillsMovedUpCount ?? 0;
  const stats = [
    {
      label: movedUpCount === 1 ? "skill moved up" : "skills moved up",
      count: movedUpCount,
      tone: "text-accent-on-section",
    },
    {
      label: "rated for the first time",
      count: season?.skillsFirstRatedCount ?? 0,
      tone: "text-text-on-section",
    },
  ].filter(({ count }) => count > 0);

  return (
    <section
      aria-labelledby="overview-season-heading"
      className="grid gap-7 rounded-media border border-divider-section bg-section p-6 text-text-on-section tablet:grid-cols-[minmax(0,1fr)_minmax(0,320px)] tablet:p-8"
    >
      <div>
        <h2 id="overview-season-heading" className={EYEBROW_ON_SECTION}>
          This season
        </h2>
        {stats.length > 0 ? (
          <dl className="mt-2 flex flex-wrap gap-x-10 gap-y-3">
            {stats.map(({ label, count, tone }) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="mt-1 text-sm">{label}</dt>
                <dd
                  className={`${tone} m-0 font-heading text-5xl leading-none font-semibold tabular-nums [font-variation-settings:'SOFT'_100,'WONK'_0]`}
                >
                  {count}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-2 font-heading text-xl">Progress shows here as new ratings come in.</p>
        )}
        {season !== null && lastEvaluation && (
          <p className="mt-3 text-sm text-text-secondary-on-section">
            {seasonEvaluationCount === 0 ? "No" : seasonEvaluationCount}{" "}
            {seasonEvaluationCount === 1 ? "evaluation" : "evaluations"} since{" "}
            {season.startDateLabel}, last one {formatDayMonth(lastEvaluation.sessionDate)}
          </p>
        )}

        {ratedSkillCount > 0 && (
          <>
            <p className="mt-5 text-sm text-text-secondary-on-section">
              Where {firstName}&rsquo;s {ratedSkillCount} rated{" "}
              {ratedSkillCount === 1 ? "skill is" : "skills are"} now
            </p>
            <div aria-hidden="true" className="mt-2 flex h-7 overflow-hidden rounded-full">
              {levelCounts.map(({ grade, count }) => (
                <span
                  key={grade}
                  className={`${gradeFill(grade)} flex min-w-6 items-center justify-center text-xs font-bold`}
                  style={{ flexGrow: count, flexBasis: 0 }}
                >
                  {count}
                </span>
              ))}
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary-on-section">
              {levelCounts.map(({ grade, count }) => (
                <li key={grade} className="inline-flex items-center gap-1.5">
                  <i aria-hidden="true" className={`${gradeFill(grade)} h-2.5 w-2.5 rounded-[3px]`} />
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
