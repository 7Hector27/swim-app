import type { CoachSwimmerDetail, SkillInsightsResponse } from "@swim-app/shared";

import SkillsExplorer from "../skills/SkillsExplorer";
import StandingCard from "../skills/StandingCard";
import StartsSection from "../skills/StartsSection";

interface SkillsTabProps {
  swimmer: CoachSwimmerDetail;
  insights: SkillInsightsResponse;
}

export default function SkillsTab({ swimmer, insights }: SkillsTabProps) {
  return (
    <>
      <StandingCard swimmerFirstName={swimmer.firstName} insights={insights} />
      <SkillsExplorer swimmerId={swimmer.id} insights={insights} />
      <StartsSection insights={insights} />
    </>
  );
}
