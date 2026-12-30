import type { ReactNode } from "react";
import Link from "next/link";
import type { SkillInsightLevel, SkillInsightSkill } from "@swim-app/shared";

import { evaluationEditHref } from "@/lib/evaluationEditHref";
import { EYEBROW, TEXT_LINK } from "../cardStyles";
import { formatDayMonth } from "../helpers";
import SwimmerIcon from "../SwimmerIcon";
import { contextLabel, gradeLabel, gradeOfTotal } from "../skillWording";
import { swimmerTabHref } from "../swimmerTabs";
import LevelLineChart from "./LevelLineChart";
import { formatMeasurement, latestSession } from "./skillViews";

interface SkillDetailProps {
  swimmerId: string;
  skill: SkillInsightSkill;
  levels: SkillInsightLevel[];
}

// Coach-only: shows fault tags and rating notes.
export default function SkillDetail({ swimmerId, skill, levels }: SkillDetailProps) {
  const latest = latestSession(skill);
  if (latest === undefined) return null;
  const { status, nextLevel } = skill;
  const measured = [...skill.sessions].reverse().find((session) => session.measurement !== null);

  return (
    <div className="grid gap-6 rounded-card bg-surface-soft p-4 tablet:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] tablet:p-5">
      <div className="min-w-0">
        <p className={`${EYEBROW} mb-2`}>Level over time</p>
        <LevelLineChart skillName={skill.name} sessions={skill.sessions} levels={levels} />
      </div>
      <div className="min-w-0">
        <dl className="grid grid-cols-2 gap-x-5 gap-y-3.5">
          <Fact label="Now">{gradeOfTotal(skill.currentGrade, levels)}</Fact>
          {skill.ratedPerSide && (
            <Fact label="Last rated sides">
              Left {gradeLabel(latest.leftGrade, levels)}, right{" "}
              {gradeLabel(latest.rightGrade, levels)}
            </Fact>
          )}
          {status?.kind === "slipped" && (
            <Fact label="Slipped">
              {levelWord(status.fromGrade)} to {levelWord(status.toGrade)},{" "}
              {contextLabel(status.context).toLowerCase()} to{" "}
              {contextLabel(status.context).toLowerCase()}
            </Fact>
          )}
          {status?.kind === "waiting" && (
            <Fact label="Waiting on">
              {skill.waitingOnName} · {gradeLabel(status.foundationGrade, levels)}
            </Fact>
          )}
          {status?.kind === "holding" && (
            <Fact label="Holding">{status.sessionsInRow} rated sessions in a row</Fact>
          )}
          {measured?.measurement && (
            <Fact label="Measured">
              {formatMeasurement(measured.measurement)}
              {measured !== latest && ` on ${formatDayMonth(measured.sessionDate)}`}
            </Fact>
          )}
          {skill.builtOn.length > 0 && (
            <Fact label="Built on">
              {skill.builtOn.map((foundation) => (
                <span key={foundation.slug} className="block">
                  {foundation.name} · {gradeLabel(foundation.grade, levels)}
                </span>
              ))}
            </Fact>
          )}
        </dl>
        {nextLevel !== null && (
          <p className="mt-3.5 text-sm leading-relaxed text-text-secondary">
            <b className="text-heading">
              To reach {levels.find((level) => level.level === nextLevel.level)?.label}:
            </b>{" "}
            {nextLevel.text}
          </p>
        )}
        {latest.faultTags.length > 0 && (
          <div className="mt-3.5">
            <p className={EYEBROW}>Fault tags · Coach only</p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {latest.faultTags.map((faultTag) => (
                <li
                  key={faultTag}
                  className="rounded-full border border-border bg-surface-raised px-2.5 py-1 text-xs font-bold text-text"
                >
                  {faultTag}
                </li>
              ))}
            </ul>
          </div>
        )}
        {latest.notes.length > 0 && (
          <div className="mt-3.5">
            <p className={EYEBROW}>Rating note · Coach only</p>
            {latest.notes.map((note, index) => (
              <p key={index} className="mt-1 text-sm break-words text-text">
                {note}
              </p>
            ))}
          </div>
        )}
        <Link
          href={evaluationEditHref(
            {
              swimmerId,
              returnTo: swimmerTabHref(swimmerId, "skills"),
              ...(!skill.isComposite && { skillSlug: skill.slug }),
            },
            latest.sessionId,
          )}
          className={`${TEXT_LINK} mt-1`}
        >
          Open {formatDayMonth(latest.sessionDate)} evaluation
          <SwimmerIcon name="chevronRight" size={14} />
        </Link>
      </div>
    </div>
  );
}

function levelWord(grade: SkillInsightSkill["currentGrade"]): string {
  if (grade === "not_legal") return "not legal";
  if (grade === "no_concept") return "no concept";
  return String(grade);
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className={EYEBROW}>{label}</dt>
      <dd className="mt-0.5 text-sm font-bold text-heading">{children}</dd>
    </div>
  );
}
