"use client";

import { useMemo, useState } from "react";
import type {
  ParentSkillProgress,
  ParentSwimmer,
  ParentSwimmerProgressResponse,
  StartProgress,
} from "@swim-app/shared";

import { formatShortMonthDay, levelNameForAverage } from "../helpers";
import styles from "../SwimmerPageContent.module.css";
import StartsEmpty from "../empty/StartsEmpty";

interface StartsPanelProps {
  swimmer: ParentSwimmer;
  progress: ParentSwimmerProgressResponse;
}

// ── Grade / status helpers ─────────────────────────────────────────────────

function statusLabel(start: StartProgress): string {
  switch (start.grade.status) {
    case "graded":
      return levelNameForAverage(start.grade.grade);
    case "in_progress":
      return "Not started";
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

  // Default to the first graded start, else the first in the list. Allows
  // the pill click to update state without URL churn (per-panel).
  const defaultSlug =
    starts.find((start) => start.grade.status === "graded")?.slug ?? starts[0]?.slug ?? null;
  const [activeSlug, setActiveSlug] = useState<string | null>(defaultSlug);

  const noGraded = !starts.some((start) => start.grade.status === "graded");
  if (noGraded) {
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
      <div role="tablist" aria-label="Starts" className="flex gap-1.5 flex-wrap">
        {starts.map((start) => {
          const isActive = start.slug === active.slug;
          const label = statusLabel(start);
          return (
            <button
              key={start.slug}
              type="button"
              role="tab"
              aria-selected={isActive}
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
          <div className="text-xs font-bold tracking-wider text-text-secondary-on-section uppercase">
            {active.name}
          </div>
          <span className="text-sm text-text-secondary-on-section">
            Each part graded 1 to 5
            {lastSessionDate ? ` · ${formatShortMonthDay(lastSessionDate)}` : ""}
          </span>
        </div>
        {activeNumber !== null && (
          <div className="mt-2 font-heading text-2xl leading-tight">
            Overall: {activeLabel}
            {activeNumber < 5 && (
              <>, moving toward {levelNameForAverage(activeNumber + 1)}</>
            )}
          </div>
        )}
        <div className="mt-5">
          <DiveArc components={active.components} />
        </div>
      </div>

      {/* ── Session-by-session grid ──────────────────────────────── */}
      {hasEnoughForGrid ? (
        <div className="bg-surface-raised border border-border rounded-card">
          <div className="p-5 tablet:p-6">
            <div className="flex justify-between items-baseline gap-2 flex-wrap">
              <h3 className="m-0 font-heading text-lg text-heading">Session by session</h3>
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
                        className="text-sm font-bold text-heading text-left pr-2 whitespace-nowrap"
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
          Shows up after {swimmer.firstName}&rsquo;s second graded start.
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

// ── Dive arc ────────────────────────────────────────────────────────────────

interface DiveArcProps {
  components: StartProgress["components"];
}

function DiveArc({ components }: DiveArcProps) {
  // Lay out component circles along a dashed arc from the block (left) to
  // the water exit (right). Positions are an approximation of the v4 mock's
  // geometry; keep the same y-arc so the dive narrative reads clearly.
  const positions = [
    { x: 60, y: 58 },
    { x: 180, y: 26 },
    { x: 300, y: 28 },
    { x: 440, y: 84 },
    { x: 560, y: 128 },
  ];
  return (
    <svg
      viewBox="0 -34 620 222"
      width="100%"
      style={{ display: "block", maxWidth: 760, margin: "0 auto" }}
      role="img"
      aria-label="Start parts, each graded out of 5"
    >
      <rect x="14" y="70" width="48" height="96" rx="6" fill="var(--color-card)" />
      <line x1="62" y1="146" x2="610" y2="146" stroke="var(--color-divider-section)" strokeWidth="2" />
      <path
        d="M60 58 C 140 4, 250 4, 330 34 S 500 110, 560 128"
        fill="none"
        stroke="var(--color-text-secondary-on-section)"
        strokeWidth="2"
        strokeDasharray="5 7"
      />
      {components.slice(0, 5).map((component, index) => {
        const position = positions[index];
        if (!position) return null;
        const grade = component.current?.grade;
        const number = typeof grade === "number" ? grade : null;
        const labelY = position.y - 28;
        const subLabelY = position.y + 38;
        return (
          <g key={component.slug}>
            <circle
              cx={position.x}
              cy={position.y}
              r={17}
              fill="var(--color-card)"
              stroke="var(--color-accent-on-section)"
              strokeWidth="2.5"
            />
            <text
              x={position.x}
              y={position.y + 6}
              textAnchor="middle"
              fontSize="16"
              fontWeight="700"
              fill="var(--color-text-on-section)"
              fontFamily="Figtree, system-ui"
            >
              {number ?? "–"}
            </text>
            <text
              x={position.x}
              y={labelY}
              textAnchor="middle"
              fontSize="13"
              fontWeight="700"
              fill="var(--color-text-on-section)"
              fontFamily="Figtree, system-ui"
            >
              {component.name}
            </text>
            <text
              x={position.x}
              y={subLabelY}
              textAnchor="middle"
              fontSize="11"
              fill="var(--color-text-secondary-on-section)"
              fontFamily="Figtree, system-ui"
            >
              {number !== null ? levelNameForAverage(number) : "Not rated"}
            </text>
          </g>
        );
      })}
    </svg>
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
        {cell.notLegal ? "NL" : "NC"}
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
          label={levelNameForAverage(grade as 1 | 2 | 3 | 4 | 5)}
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
