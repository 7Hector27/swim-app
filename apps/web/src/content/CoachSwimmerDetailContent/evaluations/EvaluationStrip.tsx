import type { SkillInsightsResponse } from "@swim-app/shared";

import { CARD } from "../cardStyles";
import { daysBetween } from "./evaluationViews";

interface EvaluationStripProps {
  insights: SkillInsightsResponse;
  // Los Angeles date.
  today: string;
}

export default function EvaluationStrip({ insights, today }: EvaluationStripProps) {
  const { evaluations, groups } = insights;
  const latest = evaluations[evaluations.length - 1];
  const coveredCount = new Set(evaluations.map((evaluation) => evaluation.groupSlug)).size;
  const daysSince = latest ? Math.max(0, daysBetween(latest.sessionDate, today)) : null;

  return (
    <dl className={`${CARD} grid grid-cols-2 gap-4 tablet:grid-cols-3`}>
      <Fact label="Evaluations so far" value={String(evaluations.length)} />
      <Fact label="Skill groups covered" value={`${coveredCount} of ${groups.length}`} />
      {daysSince === 0 ? (
        <Fact label="Last evaluation" value="Today" />
      ) : (
        daysSince !== null && (
          <Fact
            label="Since the last one"
            value={`${daysSince} ${daysSince === 1 ? "day" : "days"}`}
          />
        )
      )}
    </dl>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-sm text-text-secondary">{label}</dt>
      <dd className="text-xl font-bold text-heading">{value}</dd>
    </div>
  );
}
