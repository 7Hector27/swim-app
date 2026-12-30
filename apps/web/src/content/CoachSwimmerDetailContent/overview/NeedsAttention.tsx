"use client";

import { useState } from "react";
import type { SkillInsightLevel } from "@swim-app/shared";

import { CARD, SECTION_HEADING, TEXT_LINK } from "../cardStyles";
import { SwimmerIcon } from "../icons";
import {
  STATUS_WORDING,
  skillDisplayName,
  slipDates,
  slipSummary,
  type SlippedSkill,
} from "../skillWording";

interface NeedsAttentionProps {
  // Already sorted.
  slipped: SlippedSkill[];
  levels: SkillInsightLevel[];
}

const COLLAPSED_COUNT = 5;
const SLIPPED_TONE = "bg-danger/15 text-danger";

// Slips only. Holding and waiting skills are filters on the Skills tab.
export default function NeedsAttention({ slipped, levels }: NeedsAttentionProps) {
  const [showsAll, setShowsAll] = useState(false);
  const visible = showsAll ? slipped : slipped.slice(0, COLLAPSED_COUNT);

  return (
    <section aria-labelledby="overview-attention-heading" className="flex flex-col gap-3">
      <h2 id="overview-attention-heading" className={SECTION_HEADING}>
        Needs attention
      </h2>
      <div className={CARD}>
        {slipped.length === 0 ? (
          <p className="text-sm text-text-secondary">No open slips from the last 30 days.</p>
        ) : (
          <ul>
            {visible.map(({ skill, slip }) => (
              <li
                key={skill.slug}
                className="flex items-start gap-4 border-t border-border py-4 first:border-t-0 first:pt-0 last:pb-0"
              >
                <span
                  className={`${SLIPPED_TONE} flex h-9 w-9 flex-none items-center justify-center rounded-xl`}
                >
                  <SwimmerIcon name="arrowDown" size={15} />
                </span>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-bold text-heading">
                    {skillDisplayName(skill)}
                    <SlippedPill />
                  </p>
                  <p className="mt-0.5 text-sm text-text">{slipSummary(slip, levels)}</p>
                  <p className="mt-0.5 text-sm text-text-secondary">{slipDates(slip)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {slipped.length > COLLAPSED_COUNT && (
          <button
            type="button"
            aria-expanded={showsAll}
            onClick={() => setShowsAll((current) => !current)}
            className={`${TEXT_LINK} mt-3`}
          >
            {showsAll ? "Show fewer" : `Show all ${slipped.length}`}
          </button>
        )}
      </div>
      <dl className="flex items-start gap-2.5">
        <dt>
          <SlippedPill />
        </dt>
        <dd className="text-xs leading-relaxed text-text-secondary">
          {STATUS_WORDING.slipped.meaning}
        </dd>
      </dl>
    </section>
  );
}

function SlippedPill() {
  const { label, meaning } = STATUS_WORDING.slipped;
  return (
    <span
      title={meaning}
      className={`${SLIPPED_TONE} inline-flex flex-none items-center rounded-full px-2 py-0.5 text-xs font-bold`}
    >
      {label}
    </span>
  );
}
