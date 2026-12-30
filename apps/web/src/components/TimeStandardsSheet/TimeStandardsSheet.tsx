"use client";

import { useState } from "react";
import type {
  Sex,
  TimesViewCourseBlock,
  TimesViewEventCard,
  TimesViewSetSummary,
} from "@swim-app/shared";

import SegmentedControl from "@/components/SegmentedControl";
import SideSheet from "@/components/SideSheet";
import { cutProgress, formatSecondsToGo } from "@/lib/eventCuts";
import { pronounsFor } from "@/lib/pronouns";
import { courseName, eventKeyOf, eventName } from "@/lib/swimLabels";

interface TimeStandardsSheetProps {
  open: boolean;
  onClose: () => void;
  swimmer: { firstName: string; sex: Sex };
  block: TimesViewCourseBlock;
  // The event picked on the page. The ladder shows this one.
  activeEventKey: string;
}

type TimedEvent = TimesViewEventCard & { bestTimeHundredths: number; bestTimeString: string };

const HEADER_CELL = "py-2 text-xs font-bold tracking-wide text-text-secondary uppercase";
const NUMBER = "text-sm tabular-nums";

export default function TimeStandardsSheet({
  open,
  onClose,
  swimmer,
  block,
  activeEventKey,
}: TimeStandardsSheetProps) {
  const sets = [...block.sets].sort((setA, setB) =>
    setA.kind === setB.kind ? 0 : setA.kind === "levels" ? -1 : 1,
  );
  const [setId, setSetId] = useState(sets[0]?.id ?? "");
  const set = sets.find((entry) => entry.id === setId) ?? sets[0];
  const { possessive } = pronounsFor(swimmer);
  const capitalPossessive = possessive.charAt(0).toUpperCase() + possessive.slice(1);
  const events = block.events.filter(
    (event): event is TimedEvent =>
      event.bestTimeHundredths !== null && event.bestTimeString !== null,
  );

  return (
    <SideSheet
      open={open}
      onClose={onClose}
      title="Time standards"
      subtitle={`What ${possessive} cuts are measured against`}
      width="wide"
    >
      {set === undefined ? (
        <p className="text-sm text-text-secondary">No time standards are loaded for today.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {sets.length > 1 && (
            <SegmentedControl
              name="time-standard-set"
              legend="Time standard"
              visuallyHiddenLegend
              options={sets.map((entry) => ({ value: entry.id, label: shortSetName(entry) }))}
              value={set.id}
              onChange={setSetId}
            />
          )}
          <div>
            <p className="text-sm text-text-secondary">
              <b className="text-heading">{set.name}</b> · {formatMonthYear(set.validFrom)} to{" "}
              {formatMonthYear(set.validTo)}
            </p>
            <p className="text-sm text-text-secondary">
              {set.kind === "qualifying"
                ? "One qualifying time per event."
                : "Levels get faster from left to right."}{" "}
              {set.ageGroupLabel === null
                ? `${swimmer.firstName} is outside its age groups.`
                : `${swimmer.firstName} is in ${set.ageGroupLabel}, ${courseName(block.course).toLowerCase()}.`}
            </p>
          </div>
          {set.kind === "qualifying" ? (
            <QualifyingTable set={set} events={events} />
          ) : (
            <LevelsStandard set={set} events={events} activeEventKey={activeEventKey} />
          )}
          <p className="rounded-xl bg-surface-soft px-4 py-3 text-sm text-text">
            Only meet times count toward cuts. Practice and evaluation times do not.{" "}
            {capitalPossessive} age group is based on {possessive} age today.
          </p>
        </div>
      )}
    </SideSheet>
  );
}

function ladderFor(event: TimesViewEventCard, set: TimesViewSetSummary) {
  return event.perSet.find((chip) => chip.setId === set.id)?.ladder ?? [];
}

function LevelsStandard({
  set,
  events,
  activeEventKey,
}: {
  set: TimesViewSetSummary;
  events: TimedEvent[];
  activeEventKey: string;
}) {
  const active = events.find((event) => eventKeyOf(event) === activeEventKey);
  const activeLadder = active ? ladderFor(active, set) : [];
  // The event with the most levels names the columns.
  const levelNames = events
    .map((event) => ladderFor(event, set).map((cut) => cut.levelName))
    .reduce<string[]>((longest, names) => (names.length > longest.length ? names : longest), []);

  if (levelNames.length === 0) {
    return <p className="text-sm text-text">None of these events have a cut in this standard.</p>;
  }
  return (
    <>
      {active && activeLadder.length > 0 && <Ladder event={active} ladder={activeLadder} />}
      <div className="overflow-x-auto">
        <table className="w-full min-w-max border-collapse">
          <caption className="sr-only">Personal bests against each level</caption>
          <thead>
            <tr>
              <th scope="col" className={`${HEADER_CELL} pr-3 text-left`}>
                Event
              </th>
              <th scope="col" className={`${HEADER_CELL} pr-3 text-left`}>
                PB
              </th>
              {levelNames.map((name) => (
                <th key={name} scope="col" className={`${HEADER_CELL} min-w-16 text-center`}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {events.map((event) => {
              const ladder = ladderFor(event, set);
              const { next } = cutProgress(event.bestTimeHundredths, ladder);
              return (
                <tr key={eventKeyOf(event)} className="border-t border-border">
                  <th
                    scope="row"
                    className="h-11 pr-3 text-left text-sm font-bold whitespace-nowrap text-heading"
                  >
                    {eventName(event)}
                  </th>
                  <td className={`${NUMBER} pr-3 font-bold text-heading`}>
                    {event.bestTimeString}
                  </td>
                  {ladder.length === 0 ? (
                    <td colSpan={levelNames.length} className="text-sm text-text-secondary">
                      No cut for this event
                    </td>
                  ) : (
                    levelNames.map((name) => {
                      const cut = ladder.find((entry) => entry.levelName === name);
                      if (cut === undefined) return <td key={name} />;
                      const reached = event.bestTimeHundredths <= cut.cutHundredths;
                      const isNext = cut.levelName === next?.levelName;
                      return (
                        <td key={name} className="px-0.5 text-center">
                          <span
                            className={`${NUMBER} inline-flex min-w-14 justify-center rounded-md border border-dashed px-1.5 py-1 ${
                              reached
                                ? "border-transparent bg-cut-background font-bold text-cut-text"
                                : isNext
                                  ? "border-cut font-bold text-heading"
                                  : "border-transparent text-text-secondary"
                            }`}
                          >
                            {cut.cutString}
                            {(reached || isNext) && (
                              <span className="sr-only">{reached ? ", reached" : ", next cut"}</span>
                            )}
                          </span>
                        </td>
                      );
                    })
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary">
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="h-3 w-4 rounded-sm bg-cut-background" />
          Reached
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="h-3 w-4 rounded-sm border border-dashed border-cut" />
          Next cut
        </span>
        <span className="tablet:hidden">Swipe for faster levels.</span>
      </p>
    </>
  );
}

const LADDER_MIN_HEIGHT = 32;
const LADDER_MAX_HEIGHT = 72;

function Ladder({ event, ladder }: { event: TimedEvent; ladder: ReturnType<typeof ladderFor> }) {
  const { current, next, secondsToNext } = cutProgress(event.bestTimeHundredths, ladder);
  const status = [
    `PB ${event.bestTimeString}`,
    current && `${current.levelName} reached`,
    next &&
      secondsToNext !== null &&
      `${formatSecondsToGo(secondsToNext)} to ${next.levelName}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="rounded-card border border-border p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="font-body text-sm font-bold text-heading">{eventName(event)} ladder</h3>
        <p className="text-xs text-text-secondary">{status}</p>
      </div>
      <ol className="mt-3 flex items-end gap-1.5">
        {ladder.map((cut, index) => {
          const reached = event.bestTimeHundredths <= cut.cutHundredths;
          const tone = reached
            ? "bg-cut-background text-cut-text"
            : cut.levelName === next?.levelName
              ? "bg-cut-text text-on-accent"
              : "bg-surface-soft text-text-secondary";
          const share = ladder.length === 1 ? 1 : index / (ladder.length - 1);
          return (
            <li key={cut.levelName} className="min-w-0 flex-1 text-center">
              <span
                className={`${tone} flex items-end justify-center rounded-t-md pb-1 text-xs font-bold`}
                style={{
                  height: LADDER_MIN_HEIGHT + share * (LADDER_MAX_HEIGHT - LADDER_MIN_HEIGHT),
                }}
              >
                {cut.levelName}
              </span>
              <span className="mt-1 block text-xs text-text-secondary tabular-nums">
                {cut.cutString}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function QualifyingTable({ set, events }: { set: TimesViewSetSummary; events: TimedEvent[] }) {
  const rows = events.map((event) => {
    const cut = ladderFor(event, set)[0] ?? null;
    return {
      event,
      cut,
      secondsToGo: cut === null ? null : (event.bestTimeHundredths - cut.cutHundredths) / 100,
    };
  });
  const withCut = rows.filter((row) => row.cut !== null);
  const qualifiedCount = withCut.filter((row) => row.secondsToGo! <= 0).length;
  return (
    <div>
      <table className="w-full border-collapse">
        <caption className="sr-only">Personal bests against each qualifying time</caption>
        <thead>
          <tr>
            <th scope="col" className={`${HEADER_CELL} text-left`}>
              Event
            </th>
            <th scope="col" className={`${HEADER_CELL} text-left`}>
              PB
            </th>
            <th scope="col" className={`${HEADER_CELL} text-left`}>
              Cut
            </th>
            <th scope="col" className={`${HEADER_CELL} text-right`}>
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ event, cut, secondsToGo }) => (
            <tr key={eventKeyOf(event)} className="border-t border-border">
              <th scope="row" className="h-11 text-left text-sm font-bold text-heading">
                {eventName(event)}
              </th>
              <td className={`${NUMBER} font-bold text-heading`}>{event.bestTimeString}</td>
              <td className={`${NUMBER} text-text`}>{cut?.cutString ?? "No cut"}</td>
              <td className="text-right text-sm font-bold text-heading">
                {secondsToGo !== null &&
                  (secondsToGo <= 0 ? (
                    <span className="rounded-full bg-cut-background px-2.5 py-1 text-xs text-cut-text">
                      Qualified
                    </span>
                  ) : (
                    `${formatSecondsToGo(secondsToGo)} to go`
                  ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {withCut.length > 0 && (
        <p className="mt-3 text-sm text-text-secondary">
          {qualifiedCount} of {withCut.length} {withCut.length === 1 ? "event" : "events"} qualified
          for {shortSetName(set)}.
        </p>
      )}
    </div>
  );
}

// The switch has room for a short name only.
function shortSetName(set: TimesViewSetSummary): string {
  if (set.key === "usa-swimming") return "USA Swimming";
  if (set.key === "isl") return "ISL Champs";
  return set.name;
}

function formatMonthYear(date: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    year: "numeric",
  }).format(new Date(`${date}T12:00:00Z`));
}
