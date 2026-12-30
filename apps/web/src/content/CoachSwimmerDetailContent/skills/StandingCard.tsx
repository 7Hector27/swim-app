import type { SkillInsightsResponse } from "@swim-app/shared";

import { formatDayMonth } from "../helpers";

interface StandingCardProps {
  swimmerFirstName: string;
  insights: SkillInsightsResponse;
}

const TILE = "min-w-0 rounded-xl border border-divider-section bg-card px-4 py-3 text-text-on-section";
const LABEL = "text-xs text-text-secondary-on-section";
const ROW =
  "grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_2rem] items-center gap-4 tablet:grid-cols-[minmax(0,10rem)_minmax(0,1fr)_2.5rem]";

// Always navy, in both themes.
export default function StandingCard({ swimmerFirstName, insights }: StandingCardProps) {
  const { groups, evaluations, levels, ratedSkillCount, totalSkillCount } = insights;
  const lastEvaluation = evaluations[evaluations.length - 1];
  const strongest = groups
    .filter((group) => group.average !== null)
    .sort((groupA, groupB) => groupB.average! - groupA.average!)[0];
  const middleLevel = levels[Math.floor(levels.length / 2)];
  const position = (average: number) =>
    `${((Math.max(average, 1) - 1) / (levels.length - 1)) * 100}%`;

  return (
    <section
      aria-labelledby="skills-standing-heading"
      className="rounded-media border border-divider-section bg-section p-5 text-text-on-section tablet:p-8"
    >
      <h2
        id="skills-standing-heading"
        className="font-body text-xs font-bold tracking-wider text-text-secondary-on-section uppercase"
      >
        Where {swimmerFirstName} stands
      </h2>
      <dl className="mt-3 grid grid-cols-2 gap-3 tablet:grid-cols-3">
        <div className={TILE}>
          <dt className={LABEL}>Skills rated</dt>
          <dd className="font-heading text-2xl font-semibold">
            {ratedSkillCount} / {totalSkillCount}
          </dd>
          <dd className={LABEL}>{totalSkillCount - ratedSkillCount} not rated yet</dd>
        </div>
        <div className={TILE}>
          <dt className={LABEL}>Strongest</dt>
          <dd className="font-heading text-2xl font-semibold text-accent-on-section">
            {strongest ? strongest.average!.toFixed(1) : "None yet"}
          </dd>
          <dd className={LABEL}>{strongest?.name}</dd>
        </div>
        <div className={`${TILE} col-span-2 tablet:col-span-1`}>
          <dt className={LABEL}>Last graded</dt>
          <dd className="font-heading text-2xl font-semibold">
            {lastEvaluation ? formatDayMonth(lastEvaluation.sessionDate) : "Not yet"}
          </dd>
          <dd className={LABEL}>{lastEvaluation && `${lastEvaluation.groupName} evaluation`}</dd>
        </div>
      </dl>

      <div
        aria-hidden="true"
        className={`${ROW} mt-6 hidden text-xs font-bold tracking-wide text-text-secondary-on-section uppercase tablet:grid`}
      >
        <span>Group</span>
        <span className="flex justify-between">
          <span>1 {levels[0]?.label}</span>
          <span>
            {middleLevel?.level} {middleLevel?.label}
          </span>
          <span>
            {levels.length} {levels[levels.length - 1]?.label}
          </span>
        </span>
        <span className="text-right">Avg</span>
      </div>
      <ul className="mt-3 tablet:mt-2">
        {groups.map((group) => (
          <li
            key={group.slug}
            className={`${ROW} border-t border-divider-section py-3 first:border-t-0`}
          >
            <span className="min-w-0">
              <span className="block text-sm font-bold">{group.name}</span>
              <span className={`${LABEL} block`}>
                {group.ratedCount === 0
                  ? "Not rated yet"
                  : group.ratedCount === group.totalCount
                    ? "All rated"
                    : `${group.ratedCount} of ${group.totalCount} rated`}
              </span>
            </span>
            <span aria-hidden="true" className="relative h-1.5 rounded-full bg-divider-section">
              {group.average !== null && (
                <>
                  <span
                    className="absolute inset-y-0 left-0 rounded-full bg-accent-on-section"
                    style={{ width: position(group.average) }}
                  />
                  <span
                    className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent-on-section bg-text-on-section"
                    style={{ left: position(group.average) }}
                  />
                </>
              )}
            </span>
            <span className="text-right text-base font-bold tabular-nums">
              {group.average === null ? (
                <span className="sr-only">No average yet</span>
              ) : (
                group.average.toFixed(1)
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
