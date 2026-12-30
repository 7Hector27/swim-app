"use client";

import { useState } from "react";
import Link from "next/link";
import type { SkillInsightsResponse } from "@swim-app/shared";

import SegmentedControl from "@/components/SegmentedControl";
import { CARD, SECTION_HEADING, TEXT_LINK } from "../cardStyles";
import { SwimmerIcon } from "../icons";
import GroupFirstVsNow from "./GroupFirstVsNow";
import GroupHeatmap from "./GroupHeatmap";
import GroupPace from "./GroupPace";
import GroupTrends from "./GroupTrends";
import {
  SKILL_FILTERS,
  countByFilter,
  isRated,
  matchesFilter,
  skillsInGroup,
  type SkillFilter,
} from "./skillViews";

interface SkillsExplorerProps {
  swimmerId: string;
  insights: SkillInsightsResponse;
}

type GroupView = "heatmap" | "trends" | "firstVsNow" | "pace";

const VIEWS: { value: GroupView; label: string }[] = [
  { value: "heatmap", label: "Heatmap" },
  { value: "trends", label: "Trends" },
  { value: "firstVsNow", label: "First vs now" },
  { value: "pace", label: "Pace" },
];

export default function SkillsExplorer({ swimmerId, insights }: SkillsExplorerProps) {
  const { groups, evaluations, levels } = insights;
  const groupedSkills = insights.skills.filter((skill) => skill.groupSlugs.length > 0);
  const [filter, setFilter] = useState<SkillFilter>("all");
  const [view, setView] = useState<GroupView>("heatmap");
  const [groupSlug, setGroupSlug] = useState(
    () => groups.find((group) => group.ratedCount > 0)?.slug ?? groups[0]?.slug,
  );

  const counts = countByFilter(groupedSkills);
  const chips = groups
    .map((group) => {
      const skills = skillsInGroup(group, groupedSkills);
      return { group, skills, matching: skills.filter((skill) => matchesFilter(skill, filter)) };
    })
    .filter((chip) => filter === "all" || chip.matching.length > 0);
  // A filter can empty the chosen group, so fall back to the first one left.
  const active = chips.find((chip) => chip.group.slug === groupSlug) ?? chips[0];

  return (
    <section aria-labelledby="skills-all-heading" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="skills-all-heading" className={SECTION_HEADING}>
          All skills
        </h2>
        <label className="relative inline-flex items-center rounded-full border border-border bg-surface-raised text-sm font-bold text-heading has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus-ring">
          <span className="pl-4">Show:</span>
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value as SkillFilter)}
            className="min-h-11 appearance-none bg-transparent pr-10 pl-1.5 font-bold outline-none"
          >
            {SKILL_FILTERS.map((option) => (
              <option
                key={option.value}
                value={option.value}
                className="bg-surface-raised text-text"
              >
                {option.label} {counts[option.value]}
              </option>
            ))}
          </select>
          <span className="pointer-events-none absolute right-4">
            <SwimmerIcon name="chevronDown" size={14} />
          </span>
        </label>
      </div>

      {active === undefined ? (
        <p className={`${CARD} text-sm text-text-secondary`}>No skills match this filter.</p>
      ) : (
        <>
          <div className="mx-[calc(var(--page-padding)*-1)] overflow-x-auto px-[var(--page-padding)] scrollbar-none tablet:mx-0 tablet:overflow-visible tablet:px-0">
            <div role="group" aria-label="Skill groups" className="flex w-max gap-2 tablet:w-auto tablet:flex-wrap">
              {chips.map(({ group, matching }) => {
                const isActive = group.slug === active.group.slug;
                return (
                  <button
                    key={group.slug}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setGroupSlug(group.slug)}
                    className={`inline-flex min-h-11 flex-none items-center gap-1.5 rounded-full border px-4 text-sm font-bold transition-transform duration-150 ease-out active:scale-[0.97] ${
                      isActive
                        ? "border-ink bg-ink text-background"
                        : "border-border bg-surface-raised text-heading"
                    }`}
                  >
                    {group.name}
                    <span className="font-normal opacity-75 tabular-nums">
                      {filter === "all" ? `${group.ratedCount}/${group.totalCount}` : matching.length}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Keyed so an open skill or "Show older" doesn't carry over. */}
          <div key={`${active.group.slug}-${filter}`} className={CARD}>
            <div className="mb-5 flex flex-col gap-3 desktop:flex-row desktop:items-start desktop:justify-between">
              <div>
                <h3 className="text-xl text-heading">{active.group.name}</h3>
                <p className="mt-1 text-sm text-text-secondary">{groupSummary(active.group)}</p>
              </div>
              {filter !== "notRated" && active.matching.length > 0 && (
                <div className="whitespace-nowrap [&_label]:px-2 tablet:[&_label]:px-4">
                  <SegmentedControl
                    name="skill-group-view"
                    legend="View"
                    visuallyHiddenLegend
                    options={VIEWS}
                    value={view}
                    onChange={setView}
                  />
                </div>
              )}
            </div>
            {renderGroup(active)}
          </div>
        </>
      )}
    </section>
  );

  function renderGroup({ skills, matching }: (typeof chips)[number]) {
    if (filter === "notRated") {
      return (
        <ul className="flex flex-wrap gap-2">
          {matching.map((skill) => (
            <li
              key={skill.slug}
              className="rounded-full border border-dashed border-placeholder-border px-3 py-1.5 text-sm font-bold text-text-secondary"
            >
              {skill.name}
            </li>
          ))}
        </ul>
      );
    }
    if (matching.length === 0) {
      return (
        <div>
          <p className="text-sm text-text-secondary">
            Not rated yet. Rate this skill group in an evaluation to see it here.
          </p>
          <Link href={`/coach/swimmers/${swimmerId}/evaluate`} className={TEXT_LINK}>
            Evaluate swimmer
            <SwimmerIcon name="chevronRight" size={14} />
          </Link>
        </div>
      );
    }
    const unratedCount = skills.filter((skill) => !isRated(skill)).length;
    return (
      <>
        {view === "heatmap" && (
          <GroupHeatmap
            swimmerId={swimmerId}
            skills={matching}
            evaluations={evaluations}
            levels={levels}
          />
        )}
        {view === "trends" && <GroupTrends skills={matching} levels={levels} />}
        {view === "firstVsNow" && <GroupFirstVsNow skills={matching} levels={levels} />}
        {view === "pace" && <GroupPace skills={matching} />}
        {filter === "all" && unratedCount > 0 && (
          <button type="button" onClick={() => setFilter("notRated")} className={TEXT_LINK}>
            {unratedCount} not rated yet
            <SwimmerIcon name="chevronRight" size={14} />
          </button>
        )}
      </>
    );
  }
}

function groupSummary(group: SkillInsightsResponse["groups"][number]): string {
  if (group.average === null) return `${group.totalCount} skills`;
  const rated =
    group.ratedCount === group.totalCount
      ? `all ${group.totalCount} rated`
      : `${group.ratedCount} of ${group.totalCount} rated`;
  return `Avg ${group.average.toFixed(1)} · ${rated}`;
}
