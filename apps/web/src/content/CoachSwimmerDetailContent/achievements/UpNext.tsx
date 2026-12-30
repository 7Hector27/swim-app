import type { AchievementGoal } from "@swim-app/shared";

import type { Pronouns } from "@/lib/pronouns";
import { CARD, SECTION_HEADING } from "../cardStyles";
import { goalText, kindOf } from "./achievementWording";
import { KIND_FILL } from "./kindStyles";
import Ribbon from "./Ribbon";

interface UpNextProps {
  goals: AchievementGoal[];
  pronouns: Pronouns;
}

export default function UpNext({ goals, pronouns }: UpNextProps) {
  const isAre = pronouns.subject === "they" ? "are" : "is";
  return (
    <section aria-labelledby="up-next-heading" className="flex flex-col gap-3">
      <div>
        <h2 id="up-next-heading" className={SECTION_HEADING}>
          Up next
        </h2>
        <p className="mt-0.5 text-sm text-text-secondary">
          Closest first. Use these on deck to tell {pronouns.object} what {pronouns.subject} {isAre}{" "}
          working toward.
        </p>
      </div>
      <ol className={`${CARD} divide-y divide-border py-0 tablet:py-0`}>
        {goals.map((goal) => {
          const text = goalText(goal, pronouns);
          const kind = kindOf(goal);
          return (
            <li key={text.title + text.detail} className="flex items-center gap-4 py-4">
              <Ribbon kind={kind} isEarned={false} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <h3 className="font-body text-base font-bold text-heading">{text.title}</h3>
                  <span className="text-sm font-bold text-heading">{text.toGo}</span>
                </div>
                <p className="text-sm text-text-secondary">{text.detail}</p>
                <div
                  aria-hidden="true"
                  className="mt-2.5 h-2 overflow-hidden rounded-full bg-surface-soft"
                >
                  <div
                    className={`${KIND_FILL[kind]} h-full rounded-full`}
                    style={{ width: `${goal.progress * 100}%` }}
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
