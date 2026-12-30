import Link from "next/link";
import { SLIP_WINDOW_DAYS } from "@swim-app/shared";
import type { SkillInsightsResponse } from "@swim-app/shared";

import { SECTION_HEADING, TEXT_LINK } from "../cardStyles";
import SwimmerIcon from "../SwimmerIcon";
import { slipGroupName, slippedSkills } from "../skillWording";
import { skillFilterHref } from "../skills/skillViews";
import SlipCard from "./SlipCard";

interface NeedsAttentionProps {
  swimmerId: string;
  insights: SkillInsightsResponse;
}

const VISIBLE_COUNT = 3;
// The cards fill the row, however many there are.
const COLUMNS = ["", "", "tablet:grid-cols-2", "tablet:grid-cols-2 desktop:grid-cols-3"];

// Slips only. Holding and waiting skills are filters on the Skills tab.
export default function NeedsAttention({ swimmerId, insights }: NeedsAttentionProps) {
  const slipped = slippedSkills(insights.skills);
  const count = slipped.length;
  const visible = slipped.slice(0, VISIBLE_COUNT);

  return (
    <section aria-labelledby="overview-attention-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 id="overview-attention-heading" className={SECTION_HEADING}>
            Needs attention
          </h2>
          {count > 0 && (
            <p className="text-sm text-text-secondary">
              {count} {count === 1 ? "slip" : "slips"} in the last {SLIP_WINDOW_DAYS} days
            </p>
          )}
        </div>
        {count > 0 && (
          <p className="text-xs text-text-secondary tablet:text-sm">
            A slip is a lower rating than last time in the same context.
          </p>
        )}
      </div>
      {count === 0 ? (
        <p className="text-sm text-text-secondary">
          No slips in the last {SLIP_WINDOW_DAYS} days.
        </p>
      ) : (
        <ul className={`grid gap-3 ${COLUMNS[visible.length]}`}>
          {visible.map((entry) => (
            <SlipCard
              key={entry.skill.slug}
              slipped={entry}
              groupName={slipGroupName(entry, insights)}
              levels={insights.levels}
            />
          ))}
        </ul>
      )}
      {count > VISIBLE_COUNT && (
        <Link href={skillFilterHref(swimmerId, "slipped")} className={TEXT_LINK}>
          See all {count}
          <SwimmerIcon name="chevronRight" size={14} />
        </Link>
      )}
    </section>
  );
}
