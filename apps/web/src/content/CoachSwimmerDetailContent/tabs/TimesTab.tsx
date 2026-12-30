"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type {
  Course,
  GolfScoreTrend,
  MeetResponse,
  MeetSwimResponse,
  PersonalBest,
  Sex,
  TimesViewResponse,
} from "@swim-app/shared";

import InlineError from "@/components/InlineError";
import TimeStandardsSheet from "@/components/TimeStandardsSheet";
import { courseName, courseShort, eventKeyOf } from "@/lib/swimLabels";
import AddSwimForm from "../AddSwimForm";
import { CARD, SECTION_HEADING, TEXT_LINK } from "../cardStyles";
import SwimmerIcon from "../SwimmerIcon";
import { swimmerTabHref } from "../swimmerTabs";
import PillSelect from "../PillSelect";
import GolfScore from "../times/GolfScore";
import MeetHistory from "../times/MeetHistory";
import PersonalBestCards from "../times/PersonalBestCards";
import { droppedSinceFirst } from "../times/swims";
import SwimList from "../times/SwimList";
import TimeProgression from "../times/TimeProgression";

interface TimesTabProps {
  swimmer: { id: string; firstName: string; sex: Sex };
  swims: MeetSwimResponse[];
  personalBests: PersonalBest[];
  meets: MeetResponse[];
  // Null when it failed to load; the tab then falls back to a plain list.
  timesView: TimesViewResponse | null;
  golfTrends: GolfScoreTrend[];
  swimsFailed: boolean;
  meetsFailed: boolean;
  golfFailed: boolean;
}

export default function TimesTab({
  swimmer,
  swims,
  personalBests,
  meets,
  timesView,
  golfTrends,
  swimsFailed,
  meetsFailed,
  golfFailed,
}: TimesTabProps) {
  // "Add a meet time" in the header menu links here with ?add=1.
  const addRequested = useSearchParams().get("add") === "1";
  const [isAdding, setIsAdding] = useState(addRequested);
  const [course, setCourse] = useState<Course | undefined>(timesView?.defaultCourse);
  const [eventKey, setEventKey] = useState<string | null>(null);
  const [standardsOpen, setStandardsOpen] = useState(false);

  // Dropping ?add=1 once it's handled lets the same link open the form again.
  useEffect(() => {
    if (!addRequested) return;
    setIsAdding(true);
    window.history.replaceState(null, "", swimmerTabHref(swimmer.id, "times"));
  }, [addRequested, swimmer.id]);

  const blocks = timesView?.courses ?? [];
  const block = blocks.find((entry) => entry.course === course) ?? blocks[0];
  const event = block?.events.find((entry) => eventKeyOf(entry) === eventKey) ?? block?.events[0];

  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className={SECTION_HEADING}>Personal bests</h2>
          <div className="flex items-center gap-2">
            {block && blocks.length > 1 && (
              <PillSelect
                label="Course"
                options={blocks.map((entry) => ({
                  value: entry.course,
                  label: courseShort(entry.course),
                }))}
                value={block.course}
                onChange={setCourse}
              />
            )}
            {/* Without the meets list the form would have nothing to pick. */}
            {!isAdding && !meetsFailed && (
              <button
                type="button"
                onClick={() => setIsAdding(true)}
                className="inline-flex min-h-11 items-center rounded-full bg-button-primary-background px-5 text-sm font-bold text-button-primary-text transition-transform duration-150 active:scale-[0.97]"
              >
                + Add time
              </button>
            )}
          </div>
        </div>
        {swimsFailed && (
          <InlineError message="Couldn't load times for this swimmer." reloadOnRetry />
        )}
        {meetsFailed && !swimsFailed && (
          <InlineError
            message="Couldn't load the meets list. Adding a time is unavailable until reload."
            reloadOnRetry
          />
        )}
        {timesView === null && !swimsFailed && (
          <InlineError
            message="Couldn't load cuts and charts. Showing recorded swims instead."
            reloadOnRetry
          />
        )}
        {isAdding && !meetsFailed && (
          <AddSwimForm
            swimmerId={swimmer.id}
            swimmerName={swimmer.firstName}
            meets={meets}
            personalBests={personalBests}
            onSuccess={() => setIsAdding(false)}
          />
        )}
        {block && event && (
          <>
            <PersonalBestCards block={block} activeKey={eventKeyOf(event)} onPick={setEventKey} />
            <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm text-text-secondary">
              {block.events.some((entry) => droppedSinceFirst(entry) !== null) && (
                <span className="inline-flex items-center gap-1.5">
                  <SwimmerIcon name="arrowDown" size={12} />
                  Time dropped since first swim
                </span>
              )}
              <span className="inline-flex flex-wrap items-center gap-x-1.5">
                {courseName(block.course)} ·
                <button
                  type="button"
                  onClick={() => setStandardsOpen(true)}
                  className={TEXT_LINK}
                >
                  View time standards
                </button>
              </span>
            </div>
          </>
        )}
      </div>

      {block && event ? (
        <div className="grid items-start gap-5 desktop:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
          <TimeProgression
            key={eventKeyOf(event)}
            block={block}
            event={event}
            onViewStandards={() => setStandardsOpen(true)}
          />
          <MeetHistory
            key={`${block.course}-${eventKeyOf(event)}`}
            swimmerId={swimmer.id}
            event={event}
            swims={swims}
          />
        </div>
      ) : timesView === null && swims.length > 0 ? (
        <SwimList swimmerId={swimmer.id} swims={swims} personalBests={personalBests} />
      ) : (
        !swimsFailed && (
          <p className={`${CARD} text-sm text-text-secondary`}>
            No meet times yet. Add one to see personal bests, cuts and a chart.
          </p>
        )
      )}

      {golfFailed ? (
        <InlineError message="Couldn't load golf scores." reloadOnRetry />
      ) : (
        <GolfScore trends={golfTrends} sex={swimmer.sex} />
      )}

      {block && event && (
        <TimeStandardsSheet
          open={standardsOpen}
          onClose={() => setStandardsOpen(false)}
          swimmer={swimmer}
          block={block}
          activeEventKey={eventKeyOf(event)}
        />
      )}
    </>
  );
}
