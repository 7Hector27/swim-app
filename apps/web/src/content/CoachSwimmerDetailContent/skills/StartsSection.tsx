"use client";

import { useState } from "react";
import type {
  SkillInsightLevel,
  SkillInsightSkill,
  SkillInsightStart,
  SkillInsightsResponse,
} from "@swim-app/shared";

import { CARD, SECTION_HEADING } from "../cardStyles";
import { formatDayMonth } from "../helpers";
import LevelBar from "../LevelBar";
import { contextInitial, contextLabel, gradeLabel } from "../skillWording";
import LevelCell from "./LevelCell";
import MeasuredTrend from "./MeasuredTrend";
import StatusMark, { StatusLegend } from "./StatusMark";
import {
  evaluationsFor,
  formatMeasurement,
  measurementUnitLabel,
} from "./skillViews";

interface StartsSectionProps {
  insights: SkillInsightsResponse;
}

const START_COLUMNS = 4;
const START_COLUMNS_PHONE = 3;
const HEADER_CELL = "pb-2 text-xs font-bold text-text-secondary";

export default function StartsSection({ insights }: StartsSectionProps) {
  const { starts, skills, levels, evaluations } = insights;
  const partsBySlug = new Map(
    starts.map((start) => [
      start.slug,
      start.componentSlugs.flatMap((slug) => skills.find((skill) => skill.slug === slug) ?? []),
    ]),
  );
  const [activeSlug, setActiveSlug] = useState(
    () => (starts.find((start) => start.lastRatedOn !== null) ?? starts[0])?.slug,
  );
  const active = starts.find((start) => start.slug === activeSlug);
  if (active === undefined) return null;
  const activeParts = partsBySlug.get(active.slug) ?? [];
  const columns = evaluationsFor(activeParts, evaluations).slice(-START_COLUMNS);
  const phoneClass = (index: number) =>
    index < columns.length - START_COLUMNS_PHONE ? "hidden tablet:table-cell" : "";

  return (
    <section aria-labelledby="skills-starts-heading" className="flex flex-col gap-3">
      <h2 id="skills-starts-heading" className={SECTION_HEADING}>
        Starts
      </h2>
      <div role="group" aria-label="Starts" className="grid gap-3 tablet:grid-cols-3">
        {starts.map((start) => (
          <button
            key={start.slug}
            type="button"
            aria-pressed={start.slug === active.slug}
            onClick={() => setActiveSlug(start.slug)}
            className={`rounded-card border-2 bg-surface-raised p-4 text-left transition-transform duration-150 ease-out active:scale-[0.98] tablet:p-5 ${
              start.slug === active.slug ? "border-accent" : "border-border"
            }`}
          >
            <span className="flex min-h-7 items-center justify-between gap-2">
              <span className="text-base font-bold text-heading">{start.name}</span>
              <StartBadge start={start} />
            </span>
            <span className="mt-2 block">
              <LevelBar
                grade={start.grade.status === "graded" ? start.grade.grade : null}
                levelCount={levels.length}
              />
            </span>
            <span className="mt-1.5 block text-sm text-text-secondary">
              {startSummary(start, partsBySlug.get(start.slug) ?? [], levels)}
            </span>
          </button>
        ))}
      </div>

      <div className={CARD}>
        <div className="mb-4 flex flex-col gap-1 tablet:flex-row tablet:items-baseline tablet:justify-between">
          <h3 className="text-xl text-heading">{active.name}</h3>
          {active.lastRatedOn !== null && (
            <p className="text-sm text-text-secondary">
              {active.grade.status === "graded" &&
                `Grade ${active.grade.grade} · ${gradeLabel(active.grade.grade, levels)} · `}
              last rated {formatDayMonth(active.lastRatedOn)}
            </p>
          )}
        </div>
        {active.lastRatedOn === null ? (
          <p className="rounded-xl bg-surface-soft px-4 py-3 text-sm text-text">
            Not started yet. Grade it from the Starts section of an evaluation.
          </p>
        ) : (
          <table className="w-full table-fixed border-collapse">
            <caption className="sr-only">{active.name}, level per part</caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  className={`${HEADER_CELL} w-[46%] text-left uppercase tablet:w-[26%]`}
                >
                  Part
                </th>
                {columns.map((evaluation, index) => (
                  <th
                    key={evaluation.sessionId}
                    scope="col"
                    className={`${HEADER_CELL} ${phoneClass(index)} px-0.5 text-center`}
                  >
                    {formatDayMonth(evaluation.sessionDate)}
                    <span aria-hidden="true" className="font-normal">
                      {" "}
                      · {contextInitial(evaluation.context)}
                    </span>
                    <span className="sr-only">, {contextLabel(evaluation.context)}</span>
                  </th>
                ))}
                <th
                  scope="col"
                  className={`${HEADER_CELL} hidden w-[26%] text-right uppercase tablet:table-cell`}
                >
                  Measured
                </th>
              </tr>
            </thead>
            <tbody>
              {activeParts.map((part) => (
                <PartRow key={part.slug} part={part} />
              ))}
            </tbody>
          </table>
        )}
        {activeParts.some((part) => part.status !== null) && (
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-xs text-text-secondary">
            <StatusLegend />
          </div>
        )}
        <p className="mt-4 rounded-xl bg-surface-soft px-4 py-3 text-sm text-text">
          <b className="text-heading">How the start grade works:</b> the average of its{" "}
          {active.componentSlugs.length} parts, rounded down. If any part is missing, the start shows
          In progress. If any part is Not legal, the whole start is Not legal.
        </p>
      </div>
    </section>
  );

  function PartRow({ part }: { part: SkillInsightSkill }) {
    const sessionById = new Map(part.sessions.map((session) => [session.sessionId, session]));
    const measurements = part.sessions.flatMap((session) => session.measurement ?? []);
    const latest = measurements[measurements.length - 1];
    const previous = measurements[measurements.length - 2];
    return (
      <tr className="border-t border-border">
        <th scope="row" className="h-12 py-1.5 pr-2 text-left text-sm font-bold text-heading">
          <span className="flex items-center gap-2">
            {part.name}
            {part.status !== null && <StatusMark kind={part.status.kind} />}
          </span>
          {latest && (
            <>
              <span className="hidden text-xs font-normal text-text-secondary tablet:block">
                Measured in {measurementUnitLabel(latest.unit)}
              </span>
              <span className="block text-xs font-normal text-text-secondary tablet:hidden">
                {formatMeasurement(latest)}
                {previous && ` · was ${formatMeasurement(previous)}`}
              </span>
            </>
          )}
        </th>
        {columns.map((evaluation, index) => (
          <td key={evaluation.sessionId} className={`${phoneClass(index)} px-0.5`}>
            <LevelCell session={sessionById.get(evaluation.sessionId)} levels={levels} />
          </td>
        ))}
        <td className="hidden pl-4 tablet:table-cell">
          {latest && (
            <MeasuredTrend
              partName={part.name}
              measurements={measurements}
              direction={part.measurementDirection}
            />
          )}
        </td>
      </tr>
    );
  }
}

function StartBadge({ start }: { start: SkillInsightStart }) {
  if (start.grade.status === "graded") {
    return (
      <span className="text-2xl leading-none font-bold text-heading tabular-nums">
        {start.grade.grade}
      </span>
    );
  }
  const isNotLegal = start.grade.status === "not_legal";
  return (
    <span
      className={`flex-none rounded-full px-2.5 py-0.5 text-xs font-bold ${
        isNotLegal ? "bg-danger/15 text-danger" : "bg-pill-viewer-background text-pill-viewer-text"
      }`}
    >
      {isNotLegal
        ? "Not legal"
        : start.grade.status === "no_concept"
          ? "No concept"
          : start.lastRatedOn === null
            ? "Not started"
            : "In progress"}
    </span>
  );
}

function startSummary(
  start: SkillInsightStart,
  parts: SkillInsightSkill[],
  levels: SkillInsightLevel[],
): string {
  const { grade } = start;
  if (grade.status === "graded") {
    return `${gradeLabel(grade.grade, levels)} · avg ${start.average?.toFixed(1)} of ${parts.length} parts, rounded down`;
  }
  if (grade.status === "no_concept") return "No concept on any part yet";
  if (grade.status === "not_legal") {
    const notLegal = parts.find((part) => part.currentGrade === "not_legal");
    const ratedOn = notLegal?.sessions[notLegal.sessions.length - 1]?.sessionDate;
    return notLegal && ratedOn
      ? `${notLegal.name} was not legal on ${formatDayMonth(ratedOn)}`
      : "A part is not legal";
  }
  if (start.lastRatedOn === null) return `None of its ${parts.length} parts rated yet`;
  const missing = parts.filter((part) => part.sessions.length === 0).map((part) => part.name);
  const names =
    missing.length <= 2 ? `${missing.join(" and ")} missing` : `${missing.length} missing`;
  return `${parts.length - missing.length} of ${parts.length} parts rated · ${names}`;
}
