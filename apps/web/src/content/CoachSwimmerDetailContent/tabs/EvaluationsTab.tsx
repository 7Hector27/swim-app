import type { EvaluationDraft, GetEvaluationsItem } from "@swim-app/shared";
import { SCREEN_NAMES } from "@swim-app/shared";

import EvaluationsList from "@/components/EvaluationsList";
import InlineError from "@/components/InlineError";

interface EvaluationsTabProps {
  swimmerId: string;
  // Null means the fetch failed, which must never look like "none yet".
  evaluations: GetEvaluationsItem[] | null;
  drafts: EvaluationDraft[] | null;
}

export default function EvaluationsTab({ swimmerId, evaluations, drafts }: EvaluationsTabProps) {
  return (
    <section className="flex flex-col gap-4" data-testid="coach-detail-evaluations-section">
      {drafts === null && <InlineError message="Couldn't load drafts." reloadOnRetry />}
      {drafts !== null && drafts.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {drafts.map((draft) => (
            <a
              key={draft.id}
              href={`/coach/swimmers/${swimmerId}/evaluate?resumeDraft=${draft.id}`}
              className="inline-flex items-center justify-center min-h-11 px-4 rounded-full border border-accent text-accent text-sm font-bold"
            >
              Resume {SCREEN_NAMES[draft.screenSlug] ?? draft.screenSlug}
            </a>
          ))}
        </div>
      )}
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-heading">Evaluations</h2>
        {evaluations !== null && evaluations.length > 0 && (
          <a
            href={`/coach/swimmers/${swimmerId}/evaluations`}
            data-testid="coach-detail-see-all-evaluations"
            className="inline-flex items-center min-h-11 text-sm font-bold text-link hover:text-link-hover"
          >
            See all evaluations
          </a>
        )}
      </div>
      {evaluations === null ? (
        <InlineError message="Couldn't load evaluations." reloadOnRetry />
      ) : evaluations.length === 0 ? (
        <p className="text-sm text-text-secondary">No evaluations yet.</p>
      ) : (
        <EvaluationsList
          swimmerId={swimmerId}
          evaluations={evaluations}
          returnTo={`/coach/swimmers/${swimmerId}?tab=evaluations`}
        />
      )}
    </section>
  );
}
