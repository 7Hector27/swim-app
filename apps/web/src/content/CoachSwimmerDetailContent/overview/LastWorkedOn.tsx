import Link from "next/link";
import type { SkillInsightEvaluation, SkillInsightLevel, SkillInsightSkill } from "@swim-app/shared";

import { evaluationEditHref } from "@/lib/evaluationEditHref";
import { CARD, EYEBROW, SECTION_HEADING, TEXT_LINK } from "../cardStyles";
import { formatDayMonth, formatWeekdayShort } from "../helpers";
import { SwimmerIcon } from "../icons";
import { contextLabel, gradeLabel, skillDisplayName } from "../skillWording";
import { swimmerTabHref } from "../swimmerTabs";

interface LastWorkedOnProps {
  swimmerId: string;
  evaluation: SkillInsightEvaluation;
  skills: SkillInsightSkill[];
  levels: SkillInsightLevel[];
}

const MOVED_UP_LIMIT = 4;

export default function LastWorkedOn({ swimmerId, evaluation, skills, levels }: LastWorkedOnProps) {
  const rated = skills.flatMap((skill) => {
    const session = skill.sessions.find((entry) => entry.sessionId === evaluation.sessionId);
    return session && !skill.isComposite ? [{ skill, session }] : [];
  });
  const movedUp = rated.filter(({ session }) => session.change === "up");
  const note = rated.flatMap(({ session }) => session.notes)[0] ?? null;
  const hiddenCount = movedUp.length - MOVED_UP_LIMIT;

  return (
    <section aria-labelledby="overview-last-heading" className="flex flex-col gap-3">
      <h2 id="overview-last-heading" className={SECTION_HEADING}>
        Last worked on
      </h2>
      <div
        className={`${CARD} grid gap-6 tablet:grid-cols-[minmax(0,1fr)_minmax(0,320px)] tablet:gap-8`}
      >
        <div className="flex items-start gap-4">
          <div className="flex h-16 w-16 flex-none flex-col items-center justify-center rounded-card bg-surface-soft text-heading">
            <span className="text-xs font-bold text-text-secondary uppercase">
              {formatWeekdayShort(evaluation.sessionDate)}
            </span>
            <span className="text-xl leading-tight font-bold">
              {Number(evaluation.sessionDate.slice(8))}
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-text-secondary">
              {formatDayMonth(evaluation.sessionDate)} · {evaluation.groupName} evaluation ·{" "}
              {contextLabel(evaluation.context)}
            </p>
            <p className={`${EYEBROW} mt-3`}>Focus</p>
            <p className="mt-0.5 text-base font-bold break-words text-heading">
              {evaluation.coachingPriority ?? "No focus set"}
            </p>
            {note !== null && (
              <p className="mt-3 rounded-xl bg-surface-soft px-4 py-3 text-sm break-words text-text">
                &ldquo;{note}&rdquo;
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-col border-t border-border pt-5 tablet:border-t-0 tablet:border-l tablet:pt-0 tablet:pl-8">
          <h3 className={`${EYEBROW} font-body`}>Moved up that day</h3>
          {movedUp.length === 0 ? (
            <p className="mt-2 text-sm text-text-secondary">Nothing moved up in this evaluation.</p>
          ) : (
            <ul className="mt-1">
              {movedUp.slice(0, MOVED_UP_LIMIT).map(({ skill, session }) => (
                <li
                  key={skill.slug}
                  className="flex items-center gap-3 border-b border-border py-2.5 last:border-b-0"
                >
                  <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-pill-countdown-background text-pill-countdown-text">
                    <SwimmerIcon name="arrowUp" size={13} />
                  </span>
                  <span className="min-w-0 flex-1 text-sm font-bold text-heading">
                    {skillDisplayName(skill)}
                  </span>
                  <span className="flex-none text-sm text-text-secondary">
                    now {gradeLabel(session.grade, levels)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {hiddenCount > 0 && <p className="text-sm text-text-secondary">and {hiddenCount} more</p>}
          <Link
            href={evaluationEditHref(
              { swimmerId, returnTo: swimmerTabHref(swimmerId, "overview") },
              evaluation.sessionId,
            )}
            className={`${TEXT_LINK} mt-1`}
          >
            Open evaluation
            <SwimmerIcon name="chevronRight" size={14} />
          </Link>
        </div>
      </div>
    </section>
  );
}
