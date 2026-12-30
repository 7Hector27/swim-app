"use client";

import { useState } from "react";
import type { SkillInsightLevel, SkillInsightSkill } from "@swim-app/shared";

import { CARD, SECTION_HEADING, TEXT_LINK } from "../cardStyles";
import { SwimmerIcon, type SwimmerIconName } from "../icons";
import {
  STATUS_ORDER,
  STATUS_WORDING,
  explainStatus,
  skillDisplayName,
  type SkillStatusKind,
} from "../skillWording";
import StatusPill, { STATUS_TONE } from "../StatusPill";

interface NeedsAttentionProps {
  // Already filtered and sorted.
  skills: SkillInsightSkill[];
  levels: SkillInsightLevel[];
}

const STATUS_ICON: Record<SkillStatusKind, SwimmerIconName> = {
  slipped: "arrowDown",
  holding: "pause",
  waiting: "link",
};

const COLLAPSED_COUNT = 5;

export default function NeedsAttention({ skills, levels }: NeedsAttentionProps) {
  const [showsAll, setShowsAll] = useState(false);
  const visible = showsAll ? skills : skills.slice(0, COLLAPSED_COUNT);

  return (
    <section aria-labelledby="overview-attention-heading" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 tablet:flex-row tablet:items-end tablet:justify-between">
        <h2 id="overview-attention-heading" className={SECTION_HEADING}>
          Needs attention
        </h2>
        <p className="text-sm text-text-secondary">Counts only sessions where the skill was rated</p>
      </div>
      <div className={CARD}>
        {skills.length === 0 ? (
          <p className="text-sm text-text-secondary">Nothing has slipped, stalled or is waiting.</p>
        ) : (
          <ul>
            {visible.map((skill) => {
              const kind = skill.status!.kind;
              const explanation = explainStatus(skill, levels);
              return (
                <li
                  key={skill.slug}
                  className="flex items-start gap-4 border-t border-border py-4 first:border-t-0 first:pt-0 last:pb-0"
                >
                  <span
                    className={`${STATUS_TONE[kind]} flex h-9 w-9 flex-none items-center justify-center rounded-xl`}
                  >
                    <SwimmerIcon name={STATUS_ICON[kind]} size={15} />
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-bold text-heading">
                      {skillDisplayName(skill)}
                      <StatusPill kind={kind} />
                    </p>
                    <p className="mt-0.5 text-sm text-text">{explanation?.summary}</p>
                    <p className="mt-0.5 text-sm text-text-secondary">{explanation?.detail}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {skills.length > COLLAPSED_COUNT && (
          <button
            type="button"
            aria-expanded={showsAll}
            onClick={() => setShowsAll((current) => !current)}
            className={`${TEXT_LINK} mt-3`}
          >
            {showsAll ? "Show fewer" : `Show all ${skills.length}`}
          </button>
        )}
      </div>
      <dl className="grid gap-x-6 gap-y-2.5 tablet:grid-cols-3">
        {STATUS_ORDER.map((kind) => (
          <div key={kind} className="flex items-start gap-2.5">
            <dt>
              <StatusPill kind={kind} />
            </dt>
            <dd className="text-xs leading-relaxed text-text-secondary">
              {STATUS_WORDING[kind].meaning}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
