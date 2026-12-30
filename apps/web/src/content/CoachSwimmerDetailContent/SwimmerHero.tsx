import Link from "next/link";
import type { CoachSwimmerDetail } from "@swim-app/shared";

import WaveDivider from "@/components/WaveDivider";
import MoreMenu from "./MoreMenu";
import { formatDayMonth, formatWeekdayDate } from "./helpers";
import SwimmerIcon from "./SwimmerIcon";
import { swimmerTabHref } from "./swimmerTabs";

interface SwimmerHeroProps {
  swimmer: CoachSwimmerDetail;
}

const PRESS = "transition-transform duration-150 ease-out active:scale-[0.97]";

// The dot trails its item, so a wrapped line never starts with one.
const SEPARATED_ITEM = "after:mx-2.5 after:content-['·']";

export default function SwimmerHero({ swimmer }: SwimmerHeroProps) {
  const club = swimmer.clubs[0]?.otherClubName ?? swimmer.clubs[0]?.clubName ?? null;
  const { nextLesson, recentBests } = swimmer;
  const isLinked = swimmer.householdId !== null;

  return (
    <>
      <section
        aria-label="Swimmer summary"
        className="relative overflow-hidden bg-section text-text-on-section"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 80"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 top-1/2 h-20 w-full text-divider-section"
          fill="none"
          stroke="currentColor"
        >
          <path d="M0 24C240 4 480 4 720 24s480 20 720 0" vectorEffect="non-scaling-stroke" />
          <path d="M0 54C240 34 480 34 720 54s480 20 720 0" vectorEffect="non-scaling-stroke" />
        </svg>

        <div className="relative mx-auto flex max-w-content flex-col gap-5 px-page pt-4 pb-4 tablet:pt-6 desktop:flex-row desktop:items-end desktop:justify-between">
          <div className="min-w-0">
            <Link
              href="/coach/swimmers"
              className="-ml-1 inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-accent-on-section no-underline hover:text-text-on-section"
            >
              <SwimmerIcon name="chevronLeft" />
              All swimmers
            </Link>
            <h1 className="m-0 mt-1 text-4xl break-words">
              {swimmer.firstName} {swimmer.lastName}
            </h1>
            <ul className="mt-3 flex flex-wrap gap-y-1 text-base text-text-secondary-on-section">
              <li className={SEPARATED_ITEM}>Age {swimmer.age}</li>
              {club !== null && <li className={SEPARATED_ITEM}>{club}</li>}
              <li>
                {nextLesson === null ? (
                  "No lesson booked"
                ) : (
                  <Link
                    href={`/coach/lessons/${nextLesson.id}`}
                    className="text-inherit no-underline hover:text-text-on-section hover:underline"
                  >
                    Next lesson {formatWeekdayDate(nextLesson.startsAt)}
                    {nextLesson.status === "pending" && " (pending)"}
                  </Link>
                )}
              </li>
            </ul>

            <div className="mt-5 flex flex-wrap gap-2.5">
              <Link
                href={`/coach/swimmers/${swimmer.id}/evaluate`}
                className={`${PRESS} inline-flex h-12 w-full items-center justify-center gap-2 rounded-button bg-accent-on-section px-6 text-sm font-bold text-section no-underline tablet:w-auto`}
              >
                <SwimmerIcon name="evaluations" />
                Evaluate swimmer
              </Link>
              {isLinked && (
                <Link
                  href={`/coach/book?household=${swimmer.householdId}&swimmer=${swimmer.id}`}
                  className={`${PRESS} inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-button border border-divider-section px-6 text-sm font-bold text-text-on-section no-underline tablet:flex-none`}
                >
                  <SwimmerIcon name="calendar" />
                  Book lesson
                </Link>
              )}
              <MoreMenu swimmerId={swimmer.id} householdId={swimmer.householdId} />
            </div>
          </div>

          {recentBests !== null && (
            <Link
              href={swimmerTabHref(swimmer.id, "times")}
              data-testid="coach-swimmer-recent-bests"
              className={`${PRESS} flex w-full flex-none items-center gap-3.5 rounded-card border border-pb/50 bg-pb/10 px-4 py-4 text-text-on-section no-underline desktop:w-[340px]`}
            >
              <span className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-pb/20 text-pb">
                <SwimmerIcon name="achievements" size={20} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-heading text-lg font-semibold leading-tight text-pb">
                  {recentBests.count} personal {recentBests.count === 1 ? "best" : "bests"}
                </span>
                <span className="mt-0.5 block text-sm text-text-secondary-on-section">
                  {recentBests.meetName} · {formatDayMonth(recentBests.swumOn)}
                </span>
              </span>
              <SwimmerIcon name="chevronRight" />
            </Link>
          )}
        </div>
      </section>
      <WaveDivider from="section" to="background" />
    </>
  );
}
