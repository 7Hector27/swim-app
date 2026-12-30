import type { EvaluationDraft, EvaluationToFinish, SkillInsightsResponse } from "@swim-app/shared";

import InlineError from "@/components/InlineError";
import EvaluationHistory from "../evaluations/EvaluationHistory";
import EvaluationStrip from "../evaluations/EvaluationStrip";
import ToFinish from "../evaluations/ToFinish";

interface EvaluationsTabProps {
  swimmerId: string;
  insights: SkillInsightsResponse;
  // Null means the fetch failed, which must never look like "nothing to finish".
  lessons: EvaluationToFinish[] | null;
  drafts: EvaluationDraft[] | null;
  // Los Angeles date.
  today: string;
}

export default function EvaluationsTab({
  swimmerId,
  insights,
  lessons,
  drafts,
  today,
}: EvaluationsTabProps) {
  const { evaluations, skills, groups, levels } = insights;
  return (
    <>
      <EvaluationStrip insights={insights} today={today} />
      {(lessons === null || drafts === null) && (
        <InlineError message="Couldn't load everything left to finish." reloadOnRetry />
      )}
      <ToFinish
        swimmerId={swimmerId}
        lessons={lessons ?? []}
        drafts={drafts ?? []}
        skills={skills}
      />
      <EvaluationHistory
        swimmerId={swimmerId}
        insights={{ evaluations, skills, groups, levels }}
        today={today}
      />
    </>
  );
}
