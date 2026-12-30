import Link from "next/link";
import type { SkillInsightGroup, SkillInsightsResponse } from "@swim-app/shared";

import CategoryRadar from "@/components/CategoryRadar";
import { changeTone } from "../skills/skillViews";
import { CARD, EYEBROW, SECTION_HEADING, TEXT_LINK } from "../cardStyles";
import SwimmerIcon from "../SwimmerIcon";
import { swimmerTabHref } from "../swimmerTabs";

interface SnapshotProps {
  swimmerId: string;
  firstName: string;
  insights: SkillInsightsResponse;
}

type RatedGroup = SkillInsightGroup & { average: number };

const TILE = "rounded-xl bg-surface-soft px-4 py-3";

export default function Snapshot({ swimmerId, firstName, insights }: SnapshotProps) {
  const { groups } = insights;
  const rated = groups
    .filter((group): group is RatedGroup => group.average !== null)
    .sort((groupA, groupB) => groupB.average - groupA.average);
  const unrated = groups.filter((group) => group.average === null);
  const strongest = rated[0];
  const strongestChange = (strongest && groupChange(strongest)) ?? 0;

  return (
    <section aria-labelledby="overview-snapshot-heading" className="flex flex-col gap-3">
      <h2 id="overview-snapshot-heading" className={SECTION_HEADING}>
        Snapshot
      </h2>
      <div
        className={`${CARD} grid items-center gap-6 desktop:grid-cols-[minmax(0,440px)_minmax(0,1fr)] desktop:gap-8`}
      >
        <figure className="m-0 mx-auto w-full max-w-lg rounded-card bg-surface-soft p-2 pb-4">
          <CategoryRadar
            detailed
            categories={groups.map((group) => ({
              name: group.name,
              average: group.average,
              assessedCount: group.ratedCount,
            }))}
            firstEvaluation={groups.map((group) => ({
              average: group.firstAverage,
              assessedCount: group.ratedCount,
            }))}
          />
          <figcaption className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs text-text-secondary">
            <span className="inline-flex items-center gap-1.5">
              <i className="h-0.5 w-4 bg-accent" />
              Now
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="w-4 border-t-2 border-dashed border-text" />
              First evaluation
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="h-2.5 w-2.5 rounded-full border border-dashed border-text-secondary" />
              Not rated
            </span>
          </figcaption>
        </figure>

        <div className="flex min-w-0 flex-col gap-5">
          <dl className="grid grid-cols-2 gap-3">
            {strongest && (
              <div className={TILE}>
                <dt className={EYEBROW}>Strongest</dt>
                <dd className="mt-0.5 text-base font-bold text-heading">{strongest.name}</dd>
                <dd className="text-xs text-text-secondary">
                  {strongest.average.toFixed(1)} avg
                  {strongestChange > 0 && ` · up ${strongestChange.toFixed(1)} since first evaluation`}
                </dd>
              </div>
            )}
            <div className={TILE}>
              <dt className={EYEBROW}>Coverage</dt>
              <dd className="mt-0.5 text-base font-bold text-heading">
                {rated.length} of {groups.length} groups
              </dd>
              <dd className="text-xs text-text-secondary">
                {insights.ratedSkillCount} of {insights.totalSkillCount} skills rated
              </dd>
            </div>
          </dl>

          <ul className="flex flex-col gap-3.5">
            {rated.map((group) => (
              <GroupRow key={group.slug} group={group} levelCount={insights.levels.length} />
            ))}
          </ul>

          {unrated.length > 0 && (
            <div className="border-t border-border pt-4">
              <h3 className={`${EYEBROW} font-body`}>
                Not rated yet · {unrated.length} {unrated.length === 1 ? "group" : "groups"}
              </h3>
              <ul className="mt-2 flex flex-wrap gap-2">
                {unrated.map((group) => (
                  <li
                    key={group.slug}
                    className="rounded-full border border-dashed border-placeholder-border px-3 py-1 text-xs font-bold text-text-secondary"
                  >
                    {group.name}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <p className="text-xs text-text-secondary">
              Bar is the current average. The tick is where {firstName} started.
            </p>
            <Link href={swimmerTabHref(swimmerId, "skills")} className={TEXT_LINK}>
              See all skills
              <SwimmerIcon name="chevronRight" size={14} />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function groupChange({ ratedInBoth }: RatedGroup): number | null {
  if (ratedInBoth === null) return null;
  return Math.round((ratedInBoth.latestAverage - ratedInBoth.firstAverage) * 10) / 10;
}

// Where the tick goes: the same skills the change is measured on. After a
// single evaluation the start is also the current average.
function startAverage({ ratedInBoth, evaluationCount, firstAverage }: RatedGroup): number | null {
  if (ratedInBoth !== null) return ratedInBoth.firstAverage;
  return evaluationCount === 1 ? firstAverage : null;
}

function changeLabel(change: number): string {
  if (change === 0) return "Same";
  return `${change > 0 ? "Up" : "Down"} ${Math.abs(change).toFixed(1)}`;
}

function GroupRow({ group, levelCount }: { group: RatedGroup; levelCount: number }) {
  const change = groupChange(group);
  const start = startAverage(group);
  const percent = (average: number) => `${(average / levelCount) * 100}%`;
  return (
    <li className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_2rem_4.5rem] items-center gap-3 text-sm tablet:grid-cols-[minmax(0,9rem)_minmax(0,1fr)_2rem_5.5rem]">
      <span className="font-bold text-heading">{group.name}</span>
      <span aria-hidden="true" className="relative h-2 rounded-full bg-surface-soft">
        <span
          className="absolute inset-y-0 left-0 rounded-full bg-accent"
          style={{ width: percent(group.average) }}
        />
        {start !== null && (
          <span
            data-start-tick
            className="absolute -inset-y-1 w-0.5 bg-heading"
            style={{ left: percent(start) }}
          />
        )}
      </span>
      <span className="text-right font-bold tabular-nums text-heading">
        {group.average.toFixed(1)}
      </span>
      {group.evaluationCount === 1 ? (
        <span className="text-right text-xs text-text-secondary">1 evaluation</span>
      ) : (
        change !== null && (
          <span className={`text-right text-xs font-bold tabular-nums ${changeTone(change)}`}>
            {changeLabel(change)}
          </span>
        )
      )}
    </li>
  );
}
