"use client";

import { useState } from "react";
import type { SkillInsightsResponse } from "@swim-app/shared";

import { CARD, EYEBROW, SECTION_HEADING } from "../cardStyles";
import { formatMonthName } from "../helpers";
import SwimmerIcon from "../SwimmerIcon";
import PillSelect from "../PillSelect";
import { contextLabel } from "../skillWording";
import EvaluationRow from "./EvaluationRow";
import {
  MIN_VISIBLE_EVALUATIONS,
  filterEvaluations,
  groupByMonth,
  summarizeEvaluations,
  visibleMonths,
  type ContextFilter,
} from "./evaluationViews";

interface EvaluationHistoryProps {
  swimmerId: string;
  insights: Pick<SkillInsightsResponse, "evaluations" | "skills" | "groups" | "levels">;
  // Los Angeles date.
  today: string;
}

const CONTEXT_FILTERS: ContextFilter[] = ["all", "drill", "practice", "race"];

export default function EvaluationHistory({ swimmerId, insights, today }: EvaluationHistoryProps) {
  const [context, setContext] = useState<ContextFilter>("all");
  const [groupSlug, setGroupSlug] = useState("all");
  const [minimumShown, setMinimumShown] = useState(MIN_VISIBLE_EVALUATIONS);

  const summaries = summarizeEvaluations(insights.evaluations, insights.skills);
  const evaluatedGroups = insights.groups.filter((group) =>
    insights.evaluations.some((evaluation) => evaluation.groupSlug === group.slug),
  );
  const matching = filterEvaluations(summaries, context, groupSlug);
  const months = groupByMonth(matching);
  const visible = visibleMonths(months, minimumShown);
  const shownCount = visible.reduce((total, group) => total + group.summaries.length, 0);
  const nextMonth = months[visible.length];

  function monthLabel(month: string): string {
    return formatMonthName(`${month}-01`, month.slice(0, 4) !== today.slice(0, 4));
  }

  function handleContextChange(value: ContextFilter) {
    setContext(value);
    setMinimumShown(MIN_VISIBLE_EVALUATIONS);
  }

  function handleGroupChange(value: string) {
    setGroupSlug(value);
    setMinimumShown(MIN_VISIBLE_EVALUATIONS);
  }

  return (
    <section aria-labelledby="evaluations-history-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 desktop:flex-row desktop:items-center desktop:justify-between">
        <h2 id="evaluations-history-heading" className={SECTION_HEADING}>
          Evaluations
        </h2>
        {summaries.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <div role="group" aria-label="Where it was rated" className="flex gap-2">
              {CONTEXT_FILTERS.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={option === context}
                  onClick={() => handleContextChange(option)}
                  className={`min-h-11 rounded-full border px-4 text-sm font-bold transition-transform duration-150 ease-out active:scale-[0.97] ${
                    option === context
                      ? "border-ink bg-ink text-background"
                      : "border-border bg-surface-raised text-heading"
                  }`}
                >
                  {option === "all" ? "All" : contextLabel(option)}
                </button>
              ))}
            </div>
            <PillSelect
              label="Skill group"
              options={[
                { value: "all", label: "All skill groups" },
                ...evaluatedGroups.map((group) => ({ value: group.slug, label: group.name })),
              ]}
              value={groupSlug}
              onChange={handleGroupChange}
            />
          </div>
        )}
      </div>

      <div className={CARD}>
        {summaries.length === 0 && (
          <p className="text-sm text-text-secondary">
            No evaluations yet. The first one shows up here.
          </p>
        )}
        {summaries.length > 0 && matching.length === 0 && (
          <p className="text-sm text-text-secondary">No evaluations match these filters.</p>
        )}
        <div className="flex flex-col gap-5">
          {visible.map((group) => (
            <div key={group.month}>
              <div className="flex items-baseline justify-between gap-3">
                <h3 className={`${EYEBROW} font-body`}>{monthLabel(group.month)}</h3>
                <p className="text-sm text-text-secondary">
                  {group.summaries.length}{" "}
                  {group.summaries.length === 1 ? "evaluation" : "evaluations"}
                </p>
              </div>
              <ul>
                {group.summaries.map((summary) => (
                  <EvaluationRow
                    key={summary.evaluation.sessionId}
                    swimmerId={swimmerId}
                    summary={summary}
                    levels={insights.levels}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
        {nextMonth !== undefined && (
          <div className="mt-3 flex flex-col items-center gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={() => setMinimumShown(shownCount + MIN_VISIBLE_EVALUATIONS)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border px-5 text-sm font-bold text-heading transition-transform duration-150 ease-out active:scale-[0.97]"
            >
              Show more
              <SwimmerIcon name="chevronDown" size={14} />
            </button>
            <p className="text-sm text-text-secondary">
              Showing {shownCount} of {matching.length} · {monthLabel(nextMonth.month)} and older
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
