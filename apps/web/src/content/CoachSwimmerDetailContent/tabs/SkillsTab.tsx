import type { CoachSwimmerDetail, SkillInsightsResponse } from "@swim-app/shared";

import SkillsExplorer from "../skills/SkillsExplorer";
import StandingCard from "../skills/StandingCard";
import StartsSection from "../skills/StartsSection";
import type { SkillFilter } from "../skills/skillViews";

interface SkillsTabProps {
  swimmer: CoachSwimmerDetail;
  insights: SkillInsightsResponse;
  initialFilter?: SkillFilter;
}

export default function SkillsTab({ swimmer, insights, initialFilter = "all" }: SkillsTabProps) {
  return (
    <>
      <StandingCard swimmerFirstName={swimmer.firstName} insights={insights} />
      <SkillsExplorer
        swimmerId={swimmer.id}
        insights={insights}
        initialFilter={initialFilter}
      />
      <StartsSection insights={insights} />
    </>
  );
}
