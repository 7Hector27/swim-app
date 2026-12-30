import type { TimelineFocus } from "@swim-app/shared";

import { SECTION_HEADING } from "../cardStyles";
import { formatDayMonth } from "../helpers";
import { SwimmerIcon } from "../icons";

interface FamilyViewProps {
  focus: TimelineFocus | undefined;
  hasFamily: boolean;
}

// Shows what the family gets from this tab: the current focus and nothing else.
export default function FamilyView({ focus, hasFamily }: FamilyViewProps) {
  return (
    <>
      <section
        aria-labelledby="notes-family-heading"
        className="flex flex-col gap-5 rounded-card border border-divider-section bg-section p-5 text-text-on-section tablet:flex-row tablet:items-center tablet:justify-between tablet:p-6"
      >
        <div>
          <p className="flex items-center gap-1.5 text-sm text-text-secondary-on-section">
            <SwimmerIcon name="eye" size={14} />
            {hasFamily ? "What the family sees" : "What a family will see"}
          </p>
          <h2
            id="notes-family-heading"
            className="mt-1 font-heading text-2xl font-bold text-text-on-section"
          >
            Only the current focus
          </h2>
          <p className="mt-1 text-sm text-text-secondary-on-section">
            {hasFamily
              ? "It shows on their Progress page"
              : "Once a family is linked, it shows on their Progress page"}
            , with the skill levels from your evaluations. Your notes never show up there.
          </p>
        </div>
        <div className="flex-none rounded-card bg-surface-raised p-4 text-text tablet:w-80">
          {focus === undefined ? (
            <p className="text-sm text-text-secondary">
              No focus set yet. It comes from your next evaluation.
            </p>
          ) : (
            <>
              <p className="text-sm font-bold text-text-secondary">
                {focus.coachFirstName === null
                  ? "Your coach is working on"
                  : `Coach ${focus.coachFirstName} is working on`}
              </p>
              <p className="font-heading text-xl font-bold break-words text-heading">
                {focus.body}
              </p>
              <p className="mt-1 text-sm text-text-secondary">
                Set {formatDayMonth(focus.sessionDate)} after the {focus.groupName} evaluation
              </p>
            </>
          )}
        </div>
      </section>

      <section aria-labelledby="notes-hidden-heading" className="flex flex-col gap-4">
        <div>
          <h2 id="notes-hidden-heading" className={SECTION_HEADING}>
            Notebook
          </h2>
          <OnlyYou />
        </div>
        <div className="flex flex-col items-center gap-1 rounded-card border border-dashed border-placeholder-border px-5 py-10 text-center">
          <span className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-surface-soft text-heading">
            <SwimmerIcon name="lock" size={18} />
          </span>
          <h3 className="font-heading text-lg text-heading">Your notebook is hidden</h3>
          <p className="text-sm text-text-secondary">
            Families never see your notes, rating notes or fault tags.
          </p>
        </div>
      </section>
    </>
  );
}

export function OnlyYou() {
  return (
    <p className="mt-0.5 flex items-center gap-1.5 text-sm text-text-secondary">
      <SwimmerIcon name="lock" size={14} />
      Only you can see this
    </p>
  );
}
