import Link from "next/link";
import type { CoachSwimmerDetail, SkillInsightsResponse } from "@swim-app/shared";

import { pronounsFor } from "@/lib/pronouns";
import { CARD, SECTION_HEADING } from "../cardStyles";
import LastWorkedOn from "../overview/LastWorkedOn";
import NeedsAttention from "../overview/NeedsAttention";
import SeasonCard from "../overview/SeasonCard";
import Snapshot from "../overview/Snapshot";
import WorkingOnNext, { type NextSkill } from "../overview/WorkingOnNext";
import { skillsNeedingAttention } from "../skillWording";

interface OverviewTabProps {
  swimmer: CoachSwimmerDetail;
  insights: SkillInsightsResponse;
}

const NEXT_SKILL_COUNT = 3;

export default function OverviewTab({ swimmer, insights }: OverviewTabProps) {
  const lastEvaluation = insights.evaluations[insights.evaluations.length - 1];
  if (lastEvaluation === undefined) {
    return (
      <section className={`${CARD} flex flex-col items-start gap-2`}>
        <h2 className={SECTION_HEADING}>No evaluations yet</h2>
        <p className="text-sm text-text-secondary">
          Rate {swimmer.firstName} once and this page fills in: what to work on next, what needs
          attention, and progress over the season.
        </p>
        <Link
          href={`/coach/swimmers/${swimmer.id}/evaluate`}
          className="mt-2 inline-flex min-h-11 items-center rounded-button bg-button-primary-background px-6 text-sm font-bold text-button-primary-text no-underline"
        >
          Evaluate {swimmer.firstName}
        </Link>
      </section>
    );
  }

  const pronouns = pronounsFor(swimmer);
  return (
    <>
      <LastWorkedOn
        swimmerId={swimmer.id}
        evaluation={lastEvaluation}
        skills={insights.skills}
        levels={insights.levels}
      />
      <WorkingOnNext nextSkills={nextSkills(insights)} levels={insights.levels} />
      <NeedsAttention
        skills={skillsNeedingAttention(insights.skills)}
        levels={insights.levels}
      />
      <Snapshot swimmerId={swimmer.id} pronoun={pronouns.subject} insights={insights} />
      <SeasonCard possessive={pronouns.possessive} insights={insights} />
    </>
  );
}

function nextSkills(insights: SkillInsightsResponse): NextSkill[] {
  return insights.nextSkillSlugs.slice(0, NEXT_SKILL_COUNT).flatMap((slug) => {
    const skill = insights.skills.find((entry) => entry.slug === slug);
    if (skill === undefined) return [];
    const group = insights.groups.find((entry) => entry.slug === skill.groupSlugs[0]);
    return [{ skill, groupName: skill.parentName ?? group?.name ?? "" }];
  });
}
