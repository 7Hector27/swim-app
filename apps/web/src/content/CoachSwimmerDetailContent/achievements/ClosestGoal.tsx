import { formatSwimTime, type AchievementGoal, type CutGoal } from "@swim-app/shared";

import { formatSecondsToGo } from "@/lib/eventCuts";
import type { Pronouns } from "@/lib/pronouns";
import { courseName, eventName } from "@/lib/swimLabels";
import { firstCutTitle, goalText } from "./achievementWording";

interface ClosestGoalProps {
  goal: AchievementGoal;
  pronouns: Pronouns;
}

export default function ClosestGoal({ goal, pronouns }: ClosestGoalProps) {
  const text = goalText(goal, pronouns);
  const isCut = goal.type === "cut";
  return (
    <section
      aria-labelledby="closest-goal-heading"
      className="rounded-card border border-divider-section bg-section p-5 text-text-on-section tablet:p-8"
    >
      <div className="flex flex-col gap-4 tablet:flex-row tablet:items-end tablet:justify-between">
        <div className="min-w-0">
          <p className="text-sm text-text-secondary-on-section">Closest to earning</p>
          <h2
            id="closest-goal-heading"
            className="font-heading text-3xl leading-tight font-bold text-text-on-section"
          >
            {isCut ? firstCutTitle(goal, pronouns) : text.title}
          </h2>
          <p className="mt-2 font-heading text-lg">
            {isCut
              ? cutEvent(goal)
              : text.detail}
          </p>
        </div>
        <p className="flex-none tablet:text-right">
          {isCut ? (
            <>
              <span className="block font-heading text-4xl leading-none font-bold">
                {formatSecondsToGo(goal.secondsToGo)}
              </span>
              <span className="text-sm text-text-secondary-on-section">
                to go at {pronouns.possessive} next meet
              </span>
            </>
          ) : (
            <span className="font-heading text-2xl font-bold">{text.toGo}</span>
          )}
        </p>
      </div>
      <GoalTrack progress={goal.progress} />
      {isCut && <CutScale goal={goal} />}
    </section>
  );
}

// The title already names the event unless it is about a first cut.
function cutEvent({ event, isFirst }: CutGoal): string {
  const course = courseName(event.course);
  return isFirst ? `${eventName(event)}, ${course.toLowerCase()}` : course;
}

// Where the swimmer is on the bar, kept this far from either end.
function trackPosition(progress: number, edge: string): string {
  return `clamp(${edge}, ${progress * 100}%, calc(100% - ${edge}))`;
}

function GoalTrack({ progress }: { progress: number }) {
  const left = trackPosition(progress, "0.75rem");
  return (
    <div aria-hidden="true" className="relative mt-7 h-2.5 rounded-full bg-divider-section">
      <span
        className="absolute inset-y-0 left-0 rounded-full bg-text-on-section"
        style={{ width: left }}
      />
      <span
        className="absolute top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-section bg-text-on-section"
        style={{ left }}
      />
      <span className="absolute -top-2 right-0 h-6 w-1 rounded-full bg-cut" />
    </div>
  );
}

function CutScale({ goal }: { goal: CutGoal }) {
  const { previous } = goal;
  // Moves the PB label out of the way of the one at either end.
  const left = trackPosition(goal.progress, previous === null ? "2.25rem" : "6.5rem");
  return (
    <div className="relative mt-3 flex justify-between text-sm text-text-secondary-on-section">
      <span>
        {previous !== null && `${previous.levelName} ${formatSwimTime(previous.cutHundredths)}`}
      </span>
      <b
        className="absolute -translate-x-1/2 whitespace-nowrap text-text-on-section"
        style={{ left }}
      >
        PB {formatSwimTime(goal.bestHundredths)}
      </b>
      <span>
        {goal.levelName} {formatSwimTime(goal.cutHundredths)}
      </span>
    </div>
  );
}
