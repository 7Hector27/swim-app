"use client";

import { useState } from "react";
import type {
  ParentScoreHistoryResponse,
  ParentSkillCategoryWithSkills,
  ParentSkillProgress,
  ParentSwimmer,
  ParentSwimmerProgressResponse,
  ScreenSlug,
  TimesViewResponse,
} from "@swim-app/shared";
import { buildScreenGroups, initialVisibleGroup } from "@/lib/screenGroups";

import {
  formatGroupList,
  levelNameForAverage,
  strongestGroup,
  weakestGroups,
} from "../helpers";
import StrokesCard from "../StrokesCard";
import styles from "../SwimmerPageContent.module.css";
import type { SectionResult } from "../SwimmerPageContent";
import SkillsEmpty from "../empty/SkillsEmpty";

interface SkillsPanelProps {
  swimmer: ParentSwimmer;
  progress: ParentSwimmerProgressResponse;
  scoreHistory: SectionResult<ParentScoreHistoryResponse>;
  categories: SectionResult<ParentSkillCategoryWithSkills[]>;
  timesView: SectionResult<TimesViewResponse>;
}

// ── Helpers scoped to this panel ────────────────────────────────────────────

// First-rated grade for a skill, side-collapsed via "weaker side wins" so
// sided skills (e.g. breath-every-3-left/right) use their lower side at
// baseline. Returns 0 when the skill has no numeric history entries.
function firstNumericGrade(skill: ParentSkillProgress): number {
  // History is newest-first; walk from the end to find the first point.
  for (let index = skill.history.length - 1; index >= 0; index -= 1) {
    const point = skill.history[index]!;
    if (typeof point.grade === "number") return point.grade;
  }
  return 0;
}

function currentNumericGrade(skill: ParentSkillProgress): number {
  const grade = skill.current?.grade;
  if (typeof grade === "number") return grade;
  return 0;
}

interface GroupBar {
  name: string;
  average: number | null;
  assessedCount: number;
  totalCount: number;
}

export default function SkillsPanel({
  swimmer,
  progress,
  scoreHistory,
  categories,
  timesView,
}: SkillsPanelProps) {
  const history = scoreHistory.ok ? scoreHistory.data : null;
  const latestPoint = history?.points[history.points.length - 1] ?? null;
  const rollups = latestPoint?.screenGroupRollups ?? [];
  const totalRated = rollups.reduce((sum, rollup) => sum + rollup.assessedCount, 0);
  const totalSkills = rollups.reduce((sum, rollup) => sum + rollup.totalCount, 0);
  const strongest = strongestGroup(rollups);
  const weakest = weakestGroups(rollups, 2);

  // Composite start components live on the Starts tab; filter them out of
  // the Skills tab so they don't double-count or confuse the per-group view.
  const startComponentSlugs = new Set(
    progress.startProgress.flatMap((start) => start.components.map((component) => component.slug)),
  );
  const displaySkills = progress.skills.filter(
    (skill) => !startComponentSlugs.has(skill.slug),
  );

  // Group skills by the nine evaluate-screen groups — the same taxonomy the
  // server emits rollups for, keyed by ScreenSlug. Grouping by `categoryName`
  // would silently fall apart for Water confidence, Starts and turns, IM
  // turns, and Racing, which don't have matching catalog category rows.
  // `buildScreenGroups` resolves each screen section's slugs against the
  // flat `displaySkills` list, so a skill shared across sections (push-off,
  // streamline-in-motion) appears under every group it belongs to.
  const screenGroups = buildScreenGroups(displaySkills);
  const groupsBySlug = new Map(
    screenGroups.map((group) => [group.screenSlug, group] as const),
  );
  const defaultSlug: ScreenSlug = initialVisibleGroup(screenGroups);
  // Hook placement: must stay above the empty-state early return below so the
  // hook order is stable across renders.
  const [activeSlug, setActiveSlug] = useState<ScreenSlug>(defaultSlug);

  // Determine what to show: if nothing is rated yet, render the empty state
  // + the category catalog (if available) as "0 of N rated" placeholders.
  if (totalRated === 0) {
    const groups = categories.ok
      ? categories.data.map((category) => ({
          name: category.name,
          totalCount: category.skills.length,
        }))
      : null;
    return <SkillsEmpty swimmerFirstName={swimmer.firstName} groups={groups} />;
  }

  const groupBars: Array<GroupBar & { screenSlug: ScreenSlug }> = rollups.map((rollup) => ({
    screenSlug: rollup.screenSlug as ScreenSlug,
    name: rollup.name,
    average: rollup.average,
    assessedCount: rollup.assessedCount,
    totalCount: rollup.totalCount,
  }));

  return (
    <>
      {/* ── Navy lead block ─────────────────────────────────────────── */}
      <div className={`${styles.rise} bg-section text-text-on-section rounded-media p-5 tablet:p-7`}>
        <h2 className="m-0">
          <div className="text-xs font-bold tracking-wider text-text-secondary-on-section uppercase">
            Where {swimmer.firstName} stands
          </div>
        </h2>
        <div className="mt-3 flex gap-3 flex-wrap">
          <StatCard label="Skills rated" value={`${totalRated} / ${totalSkills}`} sub={`${totalSkills - totalRated} not rated yet`} />
          {strongest && (
            <StatCard
              label="Strongest"
              value={strongest.average.toFixed(1)}
              sub={strongest.name}
              accent
            />
          )}
          {weakest.length > 0 && (
            <StatCard
              label="Most room to grow"
              value={weakest[0]!.average.toFixed(1)}
              sub={formatGroupList(weakest.map((group) => group.name))}
            />
          )}
        </div>

        {groupBars.length > 0 && (
          <div className="mt-5">
            <div
              aria-hidden="true"
              className="grid gap-4 text-[11px] font-bold tracking-wide uppercase text-text-secondary-on-section pb-2"
              style={{ gridTemplateColumns: "140px 1fr 44px 64px" }}
            >
              <span>Group</span>
              <span className="flex justify-between">
                <span>1 Emerging</span>
                <span>3 Competent</span>
                <span>5 Mastery</span>
              </span>
              <span className="text-right">Avg</span>
              <span className="text-right">Rated</span>
            </div>
            <ul className="m-0 p-0 list-none">
              {groupBars.map((bar, index) => (
                <li
                  key={bar.name}
                  className="grid gap-4 items-center py-3 border-t border-divider-section text-sm"
                  style={{ gridTemplateColumns: "140px 1fr 44px 64px" }}
                >
                  <span className="font-bold">{bar.name}</span>
                  <div className="relative h-2 rounded-full bg-divider-section">
                    {bar.average !== null && (
                      <span
                        className={styles.grow}
                        style={{
                          animationDelay: `${200 + index * 40}ms`,
                          position: "absolute",
                          left: 0,
                          top: 0,
                          height: 8,
                          width: `${Math.max(2, ((bar.average - 1) / 4) * 100)}%`,
                          borderRadius: 999,
                          background: "var(--color-accent-on-section)",
                        }}
                      />
                    )}
                  </div>
                  <b className="text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                    {bar.average !== null ? bar.average.toFixed(1) : "—"}
                    <span className="sr-only"> of 5</span>
                  </b>
                  <span className="text-right text-text-secondary-on-section">
                    {bar.assessedCount} of {bar.totalCount}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* ── Strokes card ──────────────────────────────────────────── */}
      <StrokesCard
        swimmerFirstName={swimmer.firstName}
        scoreHistory={scoreHistory.ok ? scoreHistory.data : null}
        timesView={timesView.ok ? timesView.data : null}
      />

      {/* ── All skills ──────────────────────────────────────────────── */}
      <section className="flex flex-col gap-3" aria-labelledby="skills-all-heading">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="skills-all-heading" className="m-0 font-heading text-xl text-heading">
            All skills
          </h2>
        </div>

        <div
          role="tablist"
          aria-label="Filter by skill group"
          className="flex gap-1.5 flex-wrap"
        >
          {groupBars.map((bar) => {
            const isActive = bar.screenSlug === activeSlug;
            return (
              <button
                key={bar.screenSlug}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveSlug(bar.screenSlug)}
                className={`${styles.press} inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-full text-sm font-bold whitespace-nowrap border ${
                  isActive
                    ? "bg-section text-text-on-section border-transparent"
                    : "bg-surface-raised text-heading border-border"
                }`}
              >
                {bar.name}
                <span className="opacity-60 font-semibold">
                  {bar.assessedCount}/{bar.totalCount}
                </span>
              </button>
            );
          })}
        </div>

        {(() => {
          const activeGroup = groupsBySlug.get(activeSlug);
          const activeBar = groupBars.find((bar) => bar.screenSlug === activeSlug);
          // De-dupe by slug — a shared skill (push-off, streamline-in-motion)
          // appears in multiple sections of a single screen, and the flat
          // "All skills" card shows it once per group.
          const skillsBySlug = new Map<string, ParentSkillProgress>();
          for (const section of activeGroup?.sections ?? []) {
            for (const skill of section.skills) {
              if (!skillsBySlug.has(skill.slug)) skillsBySlug.set(skill.slug, skill);
            }
          }
          const activeSkills = Array.from(skillsBySlug.values());
          const headingLabel = activeBar?.name ?? activeGroup?.name ?? "";

          return (
            <div className="bg-surface-raised border border-border rounded-card">
              <div className="px-5 py-5 tablet:px-6">
                <div className="flex justify-between items-baseline pb-2">
                  <div className="font-heading text-lg text-heading">{headingLabel}</div>
                  {activeBar && activeBar.average !== null && (
                    <div className="text-sm text-text-secondary">
                      Avg {activeBar.average.toFixed(1)} · {activeBar.assessedCount} of{" "}
                      {activeBar.totalCount} rated
                    </div>
                  )}
                </div>
                {activeSkills.length === 0 ? (
                  <div className="py-4 text-sm text-text-secondary">
                    No skills in this group yet.
                  </div>
                ) : (
                  activeSkills.map((skill, index) => (
                    <SkillRow key={skill.slug} skill={skill} isFirst={index === 0} />
                  ))
                )}
              </div>
            </div>
          );
        })()}
      </section>
    </>
  );
}

function SkillRow({ skill, isFirst }: { skill: ParentSkillProgress; isFirst: boolean }) {
  const current = currentNumericGrade(skill);
  const first = firstNumericGrade(skill);
  const delta = Math.max(0, current - first);
  const levelLabel = current > 0 ? levelNameForAverage(current) : "Not rated";
  return (
    <div
      className={`flex items-center justify-between gap-3 py-3 ${isFirst ? "" : "border-t border-border"}`}
    >
      <div className="min-w-0">
        <div className="text-base font-bold text-heading">{skill.name}</div>
        <div className="mt-0.5 text-sm text-text-secondary">
          {levelLabel}
          {current > 0 && (
            <>
              <span className="opacity-70"> · {current} of 5</span>
            </>
          )}
        </div>
      </div>
      <div className="flex-none flex items-center gap-3">
        {delta > 0 && (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-success">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 19V5M5 12l7-7 7 7" />
            </svg>
            Up {delta}
          </span>
        )}
        <span aria-hidden="true" className="inline-flex gap-0.5">
          {[1, 2, 3, 4, 5].map((level) => (
            <span
              key={level}
              className="rounded-full"
              style={{
                width: 16,
                height: 6,
                background:
                  level <= current ? "var(--color-accent)" : "var(--color-surface-soft)",
              }}
            />
          ))}
        </span>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub: string;
  accent?: boolean;
}) {
  return (
    <div className="flex-1 min-w-[140px]">
      <div className="bg-card text-text-on-section border border-divider-section rounded-card px-4 py-3.5">
        <div className="text-xs text-text-secondary-on-section">{label}</div>
        <div
          className="mt-1 font-heading text-2xl leading-tight"
          style={{ color: accent ? "var(--color-accent-on-section)" : "var(--color-text-on-section)" }}
        >
          {value}
        </div>
        <div className="text-xs text-text-secondary-on-section">{sub}</div>
      </div>
    </div>
  );
}
