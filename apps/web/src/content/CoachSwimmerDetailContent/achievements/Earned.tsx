"use client";

import { useState } from "react";
import type { EarnedAchievement } from "@swim-app/shared";

import type { Pronouns } from "@/lib/pronouns";
import { CARD, SECTION_HEADING } from "../cardStyles";
import { formatDayMonth } from "../helpers";
import { SwimmerIcon } from "../icons";
import { KIND_LABEL, earnedText, kindOf, type AchievementKind } from "./achievementWording";
import { KIND_FILL } from "./kindStyles";
import Ribbon from "./Ribbon";

interface EarnedProps {
  earned: EarnedAchievement[];
  pronouns: Pronouns;
  // Los Angeles date.
  today: string;
}

const SHOWN_AT_FIRST = 5;
const KINDS: AchievementKind[] = ["meets", "cuts", "skills"];

export default function Earned({ earned, pronouns, today }: EarnedProps) {
  const [showsAll, setShowsAll] = useState(false);
  const visible = showsAll ? earned : earned.slice(0, SHOWN_AT_FIRST);

  function dateLabel(date: string): string {
    const year = date.slice(0, 4);
    return year === today.slice(0, 4) ? formatDayMonth(date) : `${formatDayMonth(date)}, ${year}`;
  }

  return (
    <section aria-labelledby="earned-heading" className="flex flex-col gap-3">
      <div>
        <h2 id="earned-heading" className={SECTION_HEADING}>
          Earned
        </h2>
        {earned.length > 0 && (
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-text-secondary">
            {KINDS.map((kind) => (
              <li key={kind} className="flex items-center gap-1.5">
                <span aria-hidden="true" className={`${KIND_FILL[kind]} h-2.5 w-2.5 rounded-full`} />
                {KIND_LABEL[kind]}
              </li>
            ))}
          </ul>
        )}
      </div>
      {earned.length === 0 ? (
        <p className="text-sm text-text-secondary">
          Nothing yet. Lessons, evaluations and meets add to this on their own.
        </p>
      ) : (
        <ol className={`${CARD} divide-y divide-border py-0 tablet:py-0`}>
          {visible.map((item) => {
            const text = earnedText(item, pronouns);
            const kind = kindOf(item);
            return (
              <li
                key={`${item.earnedOn}|${text.title}|${text.detail}`}
                className="flex items-center gap-4 py-3.5"
              >
                <time
                  dateTime={item.earnedOn}
                  className="w-12 flex-none text-sm font-bold text-text-secondary tablet:w-20"
                >
                  {dateLabel(item.earnedOn)}
                </time>
                <Ribbon kind={kind} isEarned />
                <div className="min-w-0">
                  <h3 className="font-body text-base font-bold break-words text-heading">{text.title}</h3>
                  {text.detail !== null && (
                    <p className="text-sm break-words text-text-secondary">{text.detail}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {earned.length > SHOWN_AT_FIRST && (
        <button
          type="button"
          aria-expanded={showsAll}
          onClick={() => setShowsAll((current) => !current)}
          className="inline-flex min-h-11 items-center gap-1.5 self-center rounded-full border border-border bg-surface-raised px-5 text-sm font-bold text-heading transition-transform duration-150 ease-out active:scale-[0.97]"
        >
          {showsAll ? "Show fewer" : `Show all ${earned.length}`}
          <span aria-hidden="true" className={showsAll ? "rotate-180" : ""}>
            <SwimmerIcon name="chevronDown" size={14} />
          </span>
        </button>
      )}
    </section>
  );
}
