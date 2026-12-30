"use client";

import { useId, useState } from "react";
import Link from "next/link";
import type { SkillInsightLevel } from "@swim-app/shared";

import { evaluationEditHref } from "@/lib/evaluationEditHref";
import DateTile from "../DateTile";
import { formatDayMonth } from "../helpers";
import SwimmerIcon from "../SwimmerIcon";
import { contextLabel } from "../skillWording";
import { swimmerTabHref } from "../swimmerTabs";
import EvaluationChanges from "./EvaluationChanges";
import type { EvaluationSummary } from "./evaluationViews";

interface EvaluationRowProps {
  swimmerId: string;
  summary: EvaluationSummary;
  levels: SkillInsightLevel[];
}

export default function EvaluationRow({ swimmerId, summary, levels }: EvaluationRowProps) {
  const panelId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const { evaluation, ratings, counts, correctedCount, firstLabel, isLatest } = summary;
  const name = `${formatDayMonth(evaluation.sessionDate)} ${evaluation.groupName}`;
  const editHref = evaluationEditHref(
    { swimmerId, returnTo: swimmerTabHref(swimmerId, "evaluations") },
    evaluation.sessionId,
  );

  return (
    <li className="border-b border-border py-3.5 last:border-b-0">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 tablet:grid-cols-[auto_minmax(0,1fr)_auto_auto] tablet:items-center">
        <DateTile date={evaluation.sessionDate} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2">
            <h4 className="font-body text-base font-bold text-heading">{evaluation.groupName}</h4>
            {isLatest && (
              <span className="rounded-full bg-pill-manager-background px-2 py-0.5 text-xs font-bold text-pill-manager-text">
                Latest
              </span>
            )}
          </div>
          <p className="mt-0.5 text-sm text-text-secondary">
            {contextLabel(evaluation.context)} · {ratings.length}{" "}
            {ratings.length === 1 ? "rating" : "ratings"}
            {firstLabel !== null && ` · ${firstLabel}`}
            {counts.up > 0 && (
              <>
                {" · "}
                <b className="text-success">{counts.up} up</b>
              </>
            )}
            {counts.slipped > 0 && (
              <>
                {" · "}
                <b className="text-danger">{counts.slipped} slipped</b>
              </>
            )}
            {counts.same > 0 && ` · ${counts.same} same`}
            {firstLabel === null && counts.new > 0 && ` · ${counts.new} new`}
            {correctedCount > 0 && ` · ${correctedCount} corrected`}
          </p>
          {evaluation.coachingPriority !== null && (
            <p className="mt-0.5 text-sm break-words text-text-secondary">
              Priority: <b className="text-heading">{evaluation.coachingPriority}</b>
            </p>
          )}
        </div>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={panelId}
          aria-label={`What changed in the ${name} evaluation`}
          onClick={() => setIsOpen((current) => !current)}
          className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors duration-150 tablet:order-last ${isOpen ? "border-ink bg-ink text-background" : "border-border text-heading"}`}
        >
          <span
            className={`transition-transform duration-200 ease-out motion-reduce:transition-none ${isOpen ? "rotate-180" : ""}`}
          >
            <SwimmerIcon name="chevronDown" size={16} />
          </span>
        </button>
        <Link
          href={editHref}
          aria-label={`Edit the ${name} evaluation`}
          className="col-start-2 inline-flex min-h-11 items-center gap-1.5 justify-self-start rounded-full border border-border px-4 text-sm font-bold text-heading no-underline transition-transform duration-150 ease-out active:scale-[0.97] tablet:col-start-auto"
        >
          <SwimmerIcon name="edit" size={14} />
          Edit
        </Link>
      </div>
      <div id={panelId} hidden={!isOpen}>
        {isOpen && <EvaluationChanges ratings={ratings} levels={levels} editHref={editHref} />}
      </div>
    </li>
  );
}
