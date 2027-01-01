"use client";

import { useMemo, useState } from "react";
import type {
  ParentSkillProgress,
  ParentSwimmer,
  ParentSwimmerProgressResponse,
  StartProgress,
} from "@swim-app/shared";

import { formatShortMonthDay, levelName, levelNameForAverage } from "../helpers";
import StartDrawing from "../StartDrawing";
import styles from "../SwimmerPageContent.module.css";
import StartsEmpty from "../empty/StartsEmpty";

interface StartsPanelProps {
  swimmer: ParentSwimmer;
  progress: ParentSwimmerProgressResponse;
}

// ── Grade / status helpers ─────────────────────────────────────────────────

function ratedPartCount(start: StartProgress): number {
  return start.components.filter((component) => component.current !== null).length;
}

function statusLabel(start: StartProgress): string {
  switch (start.grade.status) {
    case "graded":
      return levelNameForAverage(start.grade.grade);
    case "in_progress":
      return ratedPartCount(start) === 0
        ? "Not started"
        : `${ratedPartCount(start)} of ${start.components.length} parts graded`;
    case "not_legal":
      return "Not legal";
    case "no_concept":
      return "No concept";
  }
}

function gradeNumber(start: StartProgress): number | null {
  return start.grade.status === "graded" ? start.grade.grade : null;
}

// ── Session grid ────────────────────────────────────────────────────────────

interface GridCell {
  grade: number | null;
  notLegal: boolean;
  noConcept: boolean;
}

interface Grid {
  componentNames: string[];
  // Newest-first list of up to 5 session dates that any component was rated
  // on. Each row/col index corresponds to this and `componentNames`.
  sessionDates: string[];
  // [row][col] where row is component index, col is session-date index.
  rows: GridCell[][];
}

function buildSessionGrid(
  start: StartProgress,
  skillsBySlug: Map<string, ParentSkillProgress>,
  maxSessions = 5,
): Grid {
  const componentNames: string[] = [];
  const perComponentHistory: Array<Map<string, GridCell>> = [];
  const dateUnion = new Set<string>();

  for (const component of start.components) {
    componentNames.push(component.name);
    const skill = skillsBySlug.get(component.slug);
    const perDate = new Map<string, GridCell>();
    if (skill) {
      for (const point of skill.history) {
        if (!perDate.has(point.sessionDate)) {
          perDate.set(point.sessionDate, {
            grade: typeof point.grade === "number" ? point.grade : null,
            notLegal: point.notLegal,
            noConcept: point.noConcept,
          });
        }
        dateUnion.add(point.sessionDate);
      }
    }
    perComponentHistory.push(perDate);
  }

  const sessionDates = Array.from(dateUnion).sort().reverse().slice(0, maxSessions).reverse();
  const rows: GridCell[][] = perComponentHistory.map((perDate) =>
    sessionDates.map(
      (date) => perDate.get(date) ?? { grade: null, notLegal: false, noConcept: false },
    ),
  );

  return { componentNames, sessionDates, rows };
}

// ── Panel ────────────────────────────────────────────────────────────────────

export default function StartsPanel({ swimmer, progress }: StartsPanelProps) {
  const starts = progress.startProgress;
  const skillsBySlug = useMemo(() => {
    const map = new Map<string, ParentSkillProgress>();
    for (const skill of progress.skills) map.set(skill.slug, skill);
    return map;
  }, [progress.skills]);

  // Default to the first graded start, then one with some parts graded, then
  // the first in the list. Allows
  // the pill click to update state without URL churn (per-panel).
  const defaultSlug =
    (
      starts.find((start) => start.grade.status === "graded") ??
      starts.find((start) => ratedPartCount(start) > 0) ??
      starts[0]
    )?.slug ?? null;
  const [activeSlug, setActiveSlug] = useState<string | null>(defaultSlug);

  if (starts.every((start) => ratedPartCount(start) === 0)) {
    return (
      <StartsEmpty
        swimmerFirstName={swimmer.firstName}
        starts={starts.map((start) => ({ slug: start.slug, name: start.name }))}
      />
    );
  }

  const active = starts.find((start) => start.slug === activeSlug) ?? starts[0]!;
  const activeNumber = gradeNumber(active);
  const activeLabel = statusLabel(active);
  const grid = buildSessionGrid(active, skillsBySlug);
  const gradedPartCount = active.components.filter(
    (component) => typeof component.current?.grade === "number",
  ).length;
  const hasEnoughForGrid = gradedPartCount >= 2 && grid.sessionDates.length >= 2;
  // Coaching priorities live at the top level of ParentSwimmerProgressResponse;
  // each priority has a targetSlug. For "next for this start," pick the first
  // priority whose target is either this start or one of its components.
  const activeComponentSlugs = new Set(active.components.map((component) => component.slug));
  const priorityTip = progress.coachingPriorities.find(
    (priority) =>
      priority.targetSlug === active.slug || activeComponentSlugs.has(priority.targetSlug),
  );
  const lastSessionDate = grid.sessionDates[grid.sessionDates.length - 1] ?? null;

  return (
    <>
      {/* ── Pill filter ───────────────────────────────────────────── */}
      <div role="group" aria-label="Starts" className="flex gap-1.5 flex-wrap">
        {starts.map((start) => {
          const isActive = start.slug === active.slug;
          const label = statusLabel(start);
          return (
            <button
              key={start.slug}
              type="button"
              aria-pressed={isActive}
              onClick={() => setActiveSlug(start.slug)}
              className={`${styles.press} inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-full text-sm font-bold whitespace-nowrap border ${
                isActive
                  ? "bg-section text-text-on-section border-transparent"
                  : "bg-surface-raised text-heading border-border"
              }`}
            >
              {start.name}
              {start.grade.status !== "graded" && (
                <span className="opacity-60 font-semibold">· {label}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* ── Navy lead block ───────────────────────────────────────── */}
      <div className={`${styles.rise} bg-section text-text-on-section rounded-media p-5 tablet:p-7`}>
        <div className="flex justify-between items-baseline gap-3 flex-wrap">
          <h2 className="m-0 font-body text-xs font-bold tracking-wider text-text-secondary-on-section uppercase">
            {active.name}
          </h2>
          <span className="text-sm text-text-secondary-on-section">
            Each part graded 1 to 5
            {lastSessionDate ? ` · ${formatShortMonthDay(lastSessionDate)}` : ""}
          </span>
        </div>
        <div className="mt-2 font-heading text-2xl leading-tight">
          {active.grade.status === "in_progress" ? activeLabel : `Overall: ${activeLabel}`}
          {activeNumber !== null && activeNumber < 5 && (
            <>, moving toward {levelNameForAverage(activeNumber + 1)}</>
          )}
        </div>
        <div className="mt-5">
          <StartDrawing components={active.components} />
        </div>
      </div>

      {/* ── Session-by-session grid ──────────────────────────────── */}
      {hasEnoughForGrid ? (
        <div className="bg-surface-raised border border-border rounded-card">
          <div className="p-5 tablet:p-6">
            <div className="flex justify-between items-baseline gap-2 flex-wrap">
              <h2 className="m-0 font-heading text-lg text-heading">Session by session</h2>
              <div className="text-sm text-text-secondary">Last {grid.sessionDates.length} evaluations</div>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table
                className="w-full border-separate"
                style={{ borderSpacing: "6px", tableLayout: "fixed", marginLeft: "-6px" }}
              >
                <caption className="sr-only">
                  {active.name} grade for each part, last {grid.sessionDates.length} evaluations
                </caption>
                <colgroup>
                  <col style={{ width: 140 }} />
                </colgroup>
                <thead>
                  <tr>
                    <td />
                    {grid.sessionDates.map((date) => (
                      <th
                        key={date}
                        scope="col"
                        className="text-[11px] font-bold text-text-secondary text-center pb-1 whitespace-nowrap"
                      >
                        {formatShortMonthDay(date)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {grid.componentNames.map((componentName, rowIndex) => (
                    <tr key={componentName}>
                      <th
                        scope="row"
                        className="text-sm font-bold text-heading text-left pr-2"
                      >
                        {componentName}
                      </th>
                      {grid.rows[rowIndex]!.map((cell, colIndex) => (
                        <td key={grid.sessionDates[colIndex]} style={{ padding: 0 }}>
                          <GridCellView cell={cell} delay={150 + colIndex * 50} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <GradeLegend />
          </div>
        </div>
      ) : (
        <div className="bg-surface-raised border border-border rounded-card p-5 tablet:p-6 text-sm text-text-secondary">
          A session by session table shows up here after this start is graded twice.
        </div>
      )}

      {/* ── Next for this start ──────────────────────────────────── */}
      {priorityTip && (
        <div className="bg-surface-raised border border-border rounded-card p-5 tablet:p-6">
          <div className="text-xs font-bold tracking-wider uppercase text-text-secondary">
            Next for this start
          </div>
          <div className="mt-1.5 text-base font-bold text-heading">
            {priorityTip.targetName}
          </div>
        </div>
      )}
    </>
  );
}

function GridCellView({ cell, delay }: { cell: GridCell; delay: number }) {
  if (cell.grade === null && !cell.notLegal && !cell.noConcept) {
    return (
      <span
        title="Not rated"
        className="flex items-center justify-center h-[34px] rounded-md bg-surface-soft text-text-secondary text-sm font-bold"
      >
        <span aria-hidden="true">–</span>
        <span className="sr-only">Not rated</span>
      </span>
    );
  }
  if (cell.grade === null) {
    return (
      <span className="flex items-center justify-center h-[34px] rounded-md bg-surface-soft text-text-secondary text-sm font-bold">
        <span aria-hidden="true">{cell.notLegal ? "NL" : "NC"}</span>
        <span className="sr-only">{cell.notLegal ? "Not legal" : "No concept"}</span>
      </span>
    );
  }
  const grade = cell.grade as 1 | 2 | 3 | 4 | 5;
  return (
    <span
      className={styles.pop}
      style={{
        animationDelay: `${delay}ms`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: 34,
        borderRadius: 8,
        background: `var(--color-grade-${grade})`,
        color: `var(--color-grade-${grade}-fg)`,
        fontSize: 13,
        fontWeight: 800,
      }}
    >
      {grade}
      <span className="sr-only"> {levelNameForAverage(grade)}</span>
    </span>
  );
}

function GradeLegend() {
  return (
    <ul
      aria-label="Grade key"
      className="list-none m-0 p-0 mt-3 flex gap-3 flex-wrap text-xs text-text-secondary"
    >
      <LegendItem background="var(--color-surface-soft)" color="var(--color-text-secondary)" symbol="–" label="Not rated" />
      {[1, 2, 3, 4, 5].map((grade) => (
        <LegendItem
          key={grade}
          background={`var(--color-grade-${grade})`}
          color={`var(--color-grade-${grade}-fg)`}
          symbol={String(grade)}
          label={levelName(grade as 1 | 2 | 3 | 4 | 5)}
        />
      ))}
    </ul>
  );
}

function LegendItem({
  background,
  color,
  symbol,
  label,
}: {
  background: string;
  color: string;
  symbol: string;
  label: string;
}) {
  return (
    <li className="inline-flex items-center gap-1.5">
      <i
        aria-hidden="true"
        className="not-italic flex items-center justify-center font-extrabold"
        style={{
          width: 22,
          height: 22,
          borderRadius: 6,
          background,
          color,
          fontSize: 11,
        }}
      >
        {symbol}
      </i>
      {label}
    </li>
  );
}
