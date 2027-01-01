"use client";

import Link from "next/link";
import type {
  ParentScoreHistoryResponse,
  ParentSwimmer,
  ParentSwimmerProgressResponse,
  ParentSwimmerSummarySkillsRated,
  ScoreHistoryScreenGroupRollup,
} from "@swim-app/shared";

import CategoryRadar from "@/components/CategoryRadar";
import {
  capitalizeFirstLetter,
  formatGroupList,
  formatShortMonthDay,
  currentSkillGrade,
  levelName,
  levelNameForAverage,
  levelShares,
  skillGradeLabel,
  strongestGroup,
  weakestGroups,
} from "../helpers";
import styles from "../SwimmerPageContent.module.css";
import type { SectionResult } from "../SwimmerPageContent";
import LoadFailedCard from "../LoadFailedCard";
import OverviewEmpty from "../empty/OverviewEmpty";

interface OverviewPanelProps {
  swimmer: ParentSwimmer;
  progress: ParentSwimmerProgressResponse;
  scoreHistory: SectionResult<ParentScoreHistoryResponse>;
  // The same count the picker and Skills tab show. Null when it isn't known.
  skillsRated: ParentSwimmerSummarySkillsRated | null;
  canBook: boolean;
  nextLessonLabel: string | null;
  // Null when the lessons couldn't load.
  hasHadLesson: boolean | null;
}

// Finds the newest N up-direction transitions. The server already caps
// recentChanges at 20 and sorts newest-first, so we just filter + slice.
function recentWins(history: ParentScoreHistoryResponse, limit: number) {
  return history.recentChanges
    .filter((change) => change.direction === "up")
    .slice(0, limit);
}

function latestScreenGroupRollups(
  history: ParentScoreHistoryResponse,
): ScoreHistoryScreenGroupRollup[] {
  const latest = history.points[history.points.length - 1];
  return latest ? latest.screenGroupRollups : [];
}

export default function OverviewPanel({
  swimmer,
  progress,
  scoreHistory,
  skillsRated,
  canBook,
  nextLessonLabel,
  hasHadLesson,
}: OverviewPanelProps) {
  const hasHistory = scoreHistory.ok && scoreHistory.data.points.length > 0;
  const hasAnyData = hasHistory || progress.skills.length > 0;

  if (scoreHistory.ok && !hasAnyData) {
    return (
      <OverviewEmpty
        swimmerId={swimmer.id}
        swimmerFirstName={swimmer.firstName}
        canBook={canBook}
        nextLessonLabel={nextLessonLabel}
        hasHadLesson={hasHadLesson}
      />
    );
  }

  const history = scoreHistory.ok ? scoreHistory.data : null;
  const season = history?.seasonSummary ?? null;
  const latestPoint = history?.points[history.points.length - 1] ?? null;
  const rollups = history ? latestScreenGroupRollups(history) : [];
  const levels = latestPoint
    ? levelShares(latestPoint.counts).filter((level) => level.count > 0)
    : [];
  const wins = history ? recentWins(history, 3) : [];
  const strongest = strongestGroup(rollups);
  const weakest = weakestGroups(rollups, 2);
  const workingOnNext = progress.coachingPriorities.slice(0, 3);
  const note = progress.latestCoachingPriority;

  const evalCount = history?.points.length ?? 0;
  const lastGradedDate = latestPoint
    ? formatShortMonthDay(latestPoint.sessionDate)
    : null;

  return (
    <>
      {/* ── Navy lead block ─────────────────────────────────────────── */}
      {!scoreHistory.ok ? (
        <LoadFailedCard what={`${swimmer.firstName}’s progress`} />
      ) : (
        <div
          className={`${styles.rise} bg-section text-text-on-section rounded-media p-6 tablet:p-8`}
        >
          <div className="grid grid-cols-1 tablet:grid-cols-[1fr_minmax(0,320px)] gap-7 items-start">
            <div>
              <h2 className="sr-only">Progress so far</h2>
              {season && season.skillsMovedUpCount > 0 ? (
                <div className="flex items-end gap-3 flex-wrap">
                  <span
                    aria-hidden="true"
                    className={`${styles.count} font-heading leading-[1.1] text-accent-on-section`}
                    style={
                      {
                        fontSize: "72px",
                        fontVariantNumeric: "tabular-nums",
                        ["--to" as string]: String(season.skillsMovedUpCount),
                      } as React.CSSProperties
                    }
                  />
                  <span className="sr-only">{season.skillsMovedUpCount}</span>
                  <span className="pb-2 font-heading text-xl leading-tight">
                    {season.skillsMovedUpCount === 1 ? "skill" : "skills"} moved
                    up
                    <br />
                    since {season.startDateLabel}
                  </span>
                </div>
              ) : (
                <div className="font-heading text-2xl leading-tight">
                  Progress starts to appear as new ratings come in.
                </div>
              )}
              <div className="mt-3 text-sm text-text-secondary-on-section">
                {evalCount} evaluation{evalCount === 1 ? "" : "s"}
                {lastGradedDate ? ` · last graded ${lastGradedDate}` : ""}
                {skillsRated && (
                  <div>
                    {skillsRated.rated} of {skillsRated.total} skills rated
                  </div>
                )}
              </div>

              {levels.length > 0 && (
                <>
                  <div
                    id="dist-label"
                    className="mt-5 text-xs text-text-secondary-on-section"
                  >
                    Where {swimmer.firstName}&rsquo;s rated skills are now
                  </div>
                  <div
                    role="img"
                    aria-labelledby="dist-label"
                    aria-describedby="dist-legend"
                    className={`${styles.grow} mt-2 flex h-[30px] rounded-full overflow-hidden`}
                  >
                    {levels.map((level) => (
                      <span
                        key={level.grade}
                        style={{
                          flex: level.count,
                          background: `var(--color-grade-${level.grade})`,
                          color: `var(--color-grade-${level.grade}-fg)`,
                        }}
                        className="flex items-center justify-center text-xs font-bold"
                      >
                        {level.count}
                      </span>
                    ))}
                  </div>
                  <div
                    id="dist-legend"
                    className="mt-3 flex gap-x-4 gap-y-1 flex-wrap text-xs text-text-secondary-on-section"
                  >
                    {levels.map((level) => (
                      <LegendDot
                        key={level.grade}
                        swatch={`var(--color-grade-${level.grade})`}
                        label={`${levelName(level.grade)} ${level.count}`}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>

            {wins.length > 0 && (
              <div className="bg-card text-text-on-section border border-divider-section rounded-card p-4">
                <h3 className="m-0 font-body text-xs font-bold tracking-wider text-text-secondary-on-section uppercase">
                  Recent wins
                </h3>
                <ul className="list-none m-0 p-0 mt-1">
                  {wins.map((win, index) => (
                    <li
                      key={`${win.skillSlug}-${win.sessionDate}-${index}`}
                      className={`flex gap-3 items-start py-3 ${index === 0 ? "" : "border-t border-divider-section"}`}
                    >
                      <span
                        aria-hidden="true"
                        className="flex-none w-[30px] h-[30px] rounded-full flex items-center justify-center"
                        style={{
                          background:
                            "color-mix(in srgb, var(--color-success-on-section) 18%, transparent)",
                          color: "var(--color-success-on-section)",
                        }}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M12 19V5M5 12l7-7 7 7" />
                        </svg>
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-bold">{win.skillName}</div>
                        <div className="text-xs text-text-secondary-on-section">
                          {formatShortMonthDay(win.sessionDate)}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Coach note (hidden when null) ───────────────────────────── */}
      {note && (
        <figure
          className={`${styles.rise} ${styles.riseD1} m-0 bg-surface-raised border border-border rounded-card p-5 tablet:p-6`}
        >
          <blockquote className="m-0 font-heading text-xl leading-tight text-heading">
            &ldquo;{capitalizeFirstLetter(note.text)}&rdquo;
          </blockquote>
          <figcaption className="mt-2 text-sm text-text-secondary">
            {note.coachFirstName
              ? `Coach ${note.coachFirstName}`
              : "From your coach"}
            {" · "}
            {formatShortMonthDay(note.sessionDate)}
          </figcaption>
        </figure>
      )}

      {/* ── Working on next (hidden when none) ──────────────────────── */}
      {workingOnNext.length > 0 && (
        <section
          className={`${styles.rise} ${styles.riseD2} flex flex-col gap-3`}
          aria-labelledby="overview-working-heading"
        >
          <h2
            id="overview-working-heading"
            className="m-0 font-heading text-xl text-heading"
          >
            Working on next
          </h2>
          <ul className="grid grid-cols-1 tablet:grid-cols-3 gap-3 m-0 p-0 list-none">
            {workingOnNext.map((priority) => {
              const skill = progress.skills.find(
                (entry) => entry.slug === priority.targetSlug,
              );
              const currentGrade = skill ? currentSkillGrade(skill) : null;
              const nextGrade =
                typeof currentGrade === "number" ? currentGrade + 1 : 1;
              const descriptor =
                skill?.levelDescriptors && nextGrade <= 5
                  ? skill.levelDescriptors[String(nextGrade)]
                  : undefined;
              return (
                <li
                  key={priority.targetSlug}
                  className="bg-surface-raised border border-border rounded-card p-5"
                >
                  <div className="text-xs font-bold tracking-wide text-text-secondary uppercase">
                    {skill?.categoryName ?? ""}
                  </div>
                  <div className="mt-1 text-base font-bold text-heading">
                    {priority.targetName}
                  </div>
                  <div className="mt-3 flex items-center gap-3">
                    <span aria-hidden="true" className="inline-flex gap-1">
                      {[1, 2, 3, 4, 5].map((level) => (
                        <span
                          key={level}
                          className="rounded-full"
                          style={{
                            width: 20,
                            height: 6,
                            background:
                              typeof currentGrade === "number" &&
                              level <= currentGrade
                                ? "var(--color-accent)"
                                : "var(--color-surface-soft)",
                          }}
                        />
                      ))}
                    </span>
                    <span className="text-sm font-semibold text-text">
                      {currentGrade === null
                        ? "Not started"
                        : skillGradeLabel(currentGrade)}
                      {typeof currentGrade === "number" &&
                        ` · ${currentGrade} of 5`}
                    </span>
                  </div>
                  {descriptor &&
                    typeof nextGrade === "number" &&
                    nextGrade <= 5 && (
                      <div className="mt-3 pt-3 border-t border-border text-sm leading-relaxed text-text-secondary">
                        <b className="text-heading">
                          To reach {levelNameForAverage(nextGrade)}:
                        </b>{" "}
                        {descriptor}
                      </div>
                    )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* ── Snapshot (hidden when no rollups) ───────────────────────── */}
      {rollups.length > 0 && (
        <section
          className={`${styles.rise} ${styles.riseD3} flex flex-col gap-3`}
          aria-labelledby="overview-snapshot-heading"
        >
          <h2
            id="overview-snapshot-heading"
            className="m-0 font-heading text-xl text-heading"
          >
            Snapshot
          </h2>
          <div className="bg-surface-raised border border-border rounded-card p-5 tablet:p-6">
            <div className="grid grid-cols-1 tablet:grid-cols-[minmax(0,420px)_1fr] gap-7 items-center">
              <div className="rounded-card bg-surface-soft py-2">
                <CategoryRadar
                  categories={rollups.map((rollup) => ({
                    name: rollup.name,
                    average: rollup.average,
                    assessedCount: rollup.assessedCount,
                  }))}
                />
              </div>
              <div className="flex flex-col gap-4">
                {strongest && (
                  <div>
                    <div className="text-xs font-bold tracking-wide text-text-secondary uppercase">
                      Strongest
                    </div>
                    <div className="mt-1 text-base font-bold text-heading">
                      {strongest.name}
                      <span className="text-text-secondary font-semibold">
                        {" "}
                        · {levelNameForAverage(strongest.average)}
                      </span>
                    </div>
                  </div>
                )}
                {weakest.length > 0 && (
                  <div>
                    <div className="text-xs font-bold tracking-wide text-text-secondary uppercase">
                      Most room to grow
                    </div>
                    <div className="mt-1 text-base font-bold text-heading">
                      {formatGroupList(weakest.map((group) => group.name))}
                    </div>
                  </div>
                )}
                <Link
                  href="?tab=skills"
                  scroll={false}
                  className="inline-flex min-h-11 items-center self-start text-sm font-bold text-accent no-underline"
                >
                  See all skills →
                </Link>
              </div>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

function LegendDot({ swatch, label }: { swatch: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i
        aria-hidden="true"
        className="block rounded-[3px]"
        style={{
          width: 10,
          height: 10,
          background: swatch,
          border: "1px solid var(--color-divider-section)",
        }}
      />
      {label}
    </span>
  );
}
