import { Fragment, useState } from "react";
import type { SkillInsightEvaluation, SkillInsightLevel, SkillInsightSkill } from "@swim-app/shared";

import { TEXT_LINK } from "../cardStyles";
import { formatDayMonth } from "../helpers";
import { SwimmerIcon } from "../icons";
import {
  STATUS_ORDER,
  STATUS_WORDING,
  contextInitial,
  contextLabel,
  type SkillStatusKind,
} from "../skillWording";
import LevelCell, { levelFill } from "./LevelCell";
import SkillDetail from "./SkillDetail";
import {
  RECENT_COLUMNS,
  RECENT_COLUMNS_PHONE,
  changeSinceFirst,
  changeTone,
  evaluationsFor,
  formatChange,
} from "./skillViews";

interface GroupHeatmapProps {
  swimmerId: string;
  skills: SkillInsightSkill[];
  evaluations: SkillInsightEvaluation[];
  levels: SkillInsightLevel[];
}

// Each status has its own shape, so color is never the only difference.
const STATUS_MARK: Record<SkillStatusKind, string> = {
  slipped: "rounded-full bg-danger",
  holding: "rounded-[1px] bg-text-secondary",
  waiting: "rounded-full border-2 border-accent",
};

export default function GroupHeatmap({ swimmerId, skills, evaluations, levels }: GroupHeatmapProps) {
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const [showsOlder, setShowsOlder] = useState(false);

  const allColumns = evaluationsFor(skills, evaluations);
  const columns = showsOlder ? allColumns : allColumns.slice(-RECENT_COLUMNS);
  // On a phone only the newest few stay until "Show older" is pressed.
  const phoneClass = (index: number) =>
    !showsOlder && index < columns.length - RECENT_COLUMNS_PHONE ? "hidden tablet:block" : "";
  const hasOlder = allColumns.length > RECENT_COLUMNS;
  const hasOlderOnPhone = allColumns.length > RECENT_COLUMNS_PHONE;

  const nameCell = `w-[36%] flex-none pr-2 tablet:w-[24%] ${showsOlder ? "sticky left-0 z-10 max-w-40 bg-surface-raised tablet:max-w-60" : ""}`;
  const levelCell = `min-w-0 flex-1 px-0.5 ${showsOlder ? "min-w-14" : ""}`;
  const trendCell = "flex w-6 flex-none items-center justify-end gap-1 tablet:w-20";

  return (
    <div>
      {/* Table roles on flex rows: the open skill's panel has to span a row whose
          number of visible columns changes with the screen width. */}
      <div className={showsOlder ? "overflow-x-auto" : ""}>
        <div role="table" aria-label="Level per evaluation" className={showsOlder ? "min-w-max" : ""}>
          <div role="row" className="flex items-end pb-2 text-xs font-bold text-text-secondary">
            <span role="columnheader" className={`${nameCell} uppercase`}>
              Skill
            </span>
            {columns.map((evaluation, index) => (
              <span
                key={evaluation.sessionId}
                role="columnheader"
                className={`${levelCell} ${phoneClass(index)} text-center`}
              >
                {formatDayMonth(evaluation.sessionDate)}{" "}
                <span aria-hidden="true" className="font-normal whitespace-nowrap">
                  · {contextInitial(evaluation.context)}
                </span>
                <span className="sr-only">{contextLabel(evaluation.context)}</span>
              </span>
            ))}
            <span role="columnheader" className={`${trendCell} uppercase`}>
              <span className="sr-only tablet:not-sr-only">Trend</span>
            </span>
          </div>
          {skills.map((skill) => {
            const isOpen = openSlug === skill.slug;
            const change = changeSinceFirst(skill);
            const sessionById = new Map(
              skill.sessions.map((session) => [session.sessionId, session]),
            );
            return (
              <Fragment key={skill.slug}>
                <div
                  role="row"
                  onClick={() => setOpenSlug(isOpen ? null : skill.slug)}
                  className="flex cursor-pointer items-center border-t border-border"
                >
                  <div role="rowheader" className={nameCell}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-bold text-heading"
                    >
                      <span className="min-w-0">{skill.name}</span>
                      {skill.status !== null && (
                        <span
                          title={STATUS_WORDING[skill.status.kind].meaning}
                          className={`${STATUS_MARK[skill.status.kind]} h-2 w-2 flex-none`}
                        >
                          <span className="sr-only">{STATUS_WORDING[skill.status.kind].label}</span>
                        </span>
                      )}
                    </button>
                  </div>
                  {columns.map((evaluation, index) => (
                    <div
                      key={evaluation.sessionId}
                      role="cell"
                      className={`${levelCell} ${phoneClass(index)}`}
                    >
                      <LevelCell session={sessionById.get(evaluation.sessionId)} levels={levels} />
                    </div>
                  ))}
                  <div role="cell" className={trendCell}>
                    <span
                      className={`${changeTone(change)} hidden text-sm font-bold tabular-nums tablet:inline`}
                    >
                      {change === null ? "" : formatChange(change)}
                    </span>
                    <SwimmerIcon name={isOpen ? "chevronDown" : "chevronRight"} size={14} />
                  </div>
                </div>
                {isOpen && (
                  <div role="row" className="pt-1 pb-4">
                    <div role="cell">
                      <SkillDetail swimmerId={swimmerId} skill={skill} levels={levels} />
                    </div>
                  </div>
                )}
              </Fragment>
            );
          })}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-4 text-xs text-text-secondary">
        <span className="inline-flex items-center gap-1.5">
          {levels[0]?.label}
          <span aria-hidden="true" className="inline-flex gap-0.5">
            {([1, 2, 3, 4, 5] as const).map((level) => (
              <i key={level} className={`${levelFill(level)} h-2 w-4 rounded-sm`} />
            ))}
          </span>
          {levels[levels.length - 1]?.label}
        </span>
        <span>D drill · P practice · R race</span>
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="h-3 w-4 rounded-sm border border-dashed border-border" />
          Not rated
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="h-3 w-4 rounded-sm outline-2 outline-danger" />
          Level dropped
        </span>
        {STATUS_ORDER.map((kind) => (
          <span key={kind} className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className={`${STATUS_MARK[kind]} h-2 w-2`} />
            {STATUS_WORDING[kind].label}
          </span>
        ))}
      </div>
      {hasOlderOnPhone && (
        <p
          className={`${hasOlder ? "flex" : "flex tablet:hidden"} flex-wrap items-center gap-x-3 text-xs text-text-secondary`}
        >
          <button
            type="button"
            onClick={() => setShowsOlder((current) => !current)}
            className={TEXT_LINK}
          >
            {showsOlder ? "Show recent only" : "Show older evaluations"}
          </button>
          {showsOlder ? (
            <span>{allColumns.length} shown</span>
          ) : (
            <>
              <span className="tablet:hidden">Last {RECENT_COLUMNS_PHONE} shown</span>
              <span className="hidden tablet:inline">Last {RECENT_COLUMNS} shown</span>
            </>
          )}
        </p>
      )}
    </div>
  );
}
