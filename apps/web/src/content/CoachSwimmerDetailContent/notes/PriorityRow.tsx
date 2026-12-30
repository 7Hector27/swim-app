import type { ReactNode } from "react";
import type { TimelineFocus } from "@swim-app/shared";

import { evaluationEditHref } from "@/lib/evaluationEditHref";
import ActionMenu from "../ActionMenu";
import { formatDayMonth } from "../helpers";
import SwimmerIcon from "../SwimmerIcon";
import { swimmerTabHref } from "../swimmerTabs";

interface PriorityRowProps {
  swimmerId: string;
  priority: TimelineFocus;
  hasFamily: boolean;
  // False for every priority but the newest.
  isFamilyVisible: boolean;
  skillTag: ReactNode;
}

export default function PriorityRow({
  swimmerId,
  priority,
  hasFamily,
  isFamilyVisible,
  skillTag,
}: PriorityRowProps) {
  return (
    <li className="flex items-start gap-2 rounded-xl border-l-4 border-accent bg-pill-manager-background py-3 pr-2 pl-3">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-text-secondary">
          {isFamilyVisible ? (
            <>
              <span className="inline-flex items-center gap-1.5 font-bold text-pill-manager-text">
                <SwimmerIcon name="eye" size={14} />
                {hasFamily ? "Family sees this" : "A linked family will see this"}
              </span>
              Coaching priority from the evaluation
            </>
          ) : (
            <b>Earlier priority</b>
          )}
        </p>
        <p className="mt-1 text-base font-bold break-words whitespace-pre-line text-heading">
          {priority.body}
        </p>
        {skillTag}
      </div>
      <ActionMenu
        label={`Actions for the ${formatDayMonth(priority.sessionDate)} ${priority.groupName} priority`}
        surface="page"
        items={[
          {
            label: "Open evaluation",
            href: evaluationEditHref(
              { swimmerId, returnTo: swimmerTabHref(swimmerId, "notes") },
              priority.id,
            ),
          },
        ]}
      />
    </li>
  );
}
