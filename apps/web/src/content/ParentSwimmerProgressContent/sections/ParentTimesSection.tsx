"use client";

import { useMemo, useState } from "react";
import type {
  Course,
  SwimStroke,
  TimesViewEventCard,
  TimesViewEventSetChip,
  TimesViewResponse,
  TimesViewSetSummary,
} from "@swim-app/shared";
import { formatMonthDay } from "@/lib/progressCharts";

// Mirrors the coach-side Times tab (mock 2) but read-only: no "Add swim"
// button, no edit affordances, and meet names render as plain text (parents
// can't open coach meet pages).

const COURSE_PICK: Array<{ value: Course; label: string }> = [
  { value: "scy", label: "SCY" },
  { value: "scm", label: "SCM" },
  { value: "lcm", label: "LCM" },
];

const STROKE_SHORT: Record<SwimStroke, string> = {
  free: "Free",
  back: "Back",
  breast: "Breast",
  fly: "Fly",
  im: "IM",
};

interface ParentTimesSectionProps {
  view: TimesViewResponse;
}

export default function ParentTimesSection({ view }: ParentTimesSectionProps) {
  const availableCourses = view.courses.map((block) => block.course);
  const [activeCourse, setActiveCourse] = useState<Course>(() =>
    availableCourses.includes(view.defaultCourse)
      ? view.defaultCourse
      : (availableCourses[0] ?? "scy"),
  );
  const activeBlock = view.courses.find((block) => block.course === activeCourse);

  const setNamesById = useMemo(() => {
    const map = new Map<string, string>();
    if (activeBlock) for (const set of activeBlock.sets) map.set(set.id, set.name);
    return map;
  }, [activeBlock]);
  const ageGroupLabelsById = useMemo(() => {
    const map = new Map<string, string>();
    if (activeBlock) {
      for (const set of activeBlock.sets) {
        if (set.ageGroupLabel !== null) map.set(set.id, set.ageGroupLabel);
      }
    }
    return map;
  }, [activeBlock]);

  if (availableCourses.length === 0) {
    return <p className="text-sm text-text-secondary">No meet times yet.</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      <div role="tablist" aria-label="Course" className="flex gap-2 flex-wrap">
        {COURSE_PICK.filter((option) => availableCourses.includes(option.value)).map((option) => {
          const isActive = option.value === activeCourse;
          return (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveCourse(option.value)}
              className={[
                "inline-flex items-center justify-center h-11 px-4 rounded-full font-semibold text-sm",
                "transition-transform duration-150 active:scale-[0.97]",
                "focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-focus-ring",
                isActive
                  ? "bg-accent text-on-accent border border-accent"
                  : "border border-border text-text bg-background",
              ].join(" ")}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      {activeBlock && (
        <>
          {activeBlock.sets.length > 0 && (
            <div className="flex flex-col gap-2">
              {activeBlock.sets.map((set) => (
                <SetChip key={set.id} set={set} />
              ))}
            </div>
          )}

          {activeBlock.focusEvents.length > 0 && (
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-background p-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
                Focus events
              </p>
              <ul className="flex flex-col gap-1">
                {activeBlock.focusEvents.map((focus) => (
                  <li
                    key={`${focus.setId}-${focus.eventDistance}-${focus.eventStroke}`}
                    className="flex items-baseline justify-between gap-3 text-sm"
                  >
                    <span className="text-text">
                      {focus.eventDistance} {STROKE_SHORT[focus.eventStroke] ?? focus.eventStroke}
                      <span className="text-text-secondary"> · {focus.setName}</span>
                    </span>
                    <span className="font-semibold text-accent">{focus.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {activeBlock.events.length === 0 ? (
            <p className="text-sm text-text-secondary">No times recorded in this course yet.</p>
          ) : (
            <div className="grid grid-cols-1 desktop:grid-cols-2 gap-4">
              {activeBlock.events.map((card) => (
                <ParentEventCard
                  key={`${card.eventDistance}-${card.eventStroke}`}
                  card={card}
                  setNamesById={setNamesById}
                  ageGroupLabelsById={ageGroupLabelsById}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SetChip({ set }: { set: TimesViewSetSummary }) {
  return (
    <div className="flex items-center gap-2 flex-wrap text-xs">
      <span className="font-semibold text-text">{set.name}</span>
      {set.ageGroupLabel !== null && (
        <span className="inline-flex items-center h-6 px-2 rounded-full bg-section text-accent-on-section">
          {set.ageGroupLabel}
        </span>
      )}
      {set.agingUp !== null && (
        <span className="inline-flex items-center h-6 px-2 rounded-full border border-border text-text-secondary">
          Ages up to {set.agingUp.nextAgeGroupLabel} on {formatMonthDay(set.agingUp.birthday)}
        </span>
      )}
    </div>
  );
}

interface ParentEventCardProps {
  card: TimesViewEventCard;
  setNamesById: Map<string, string>;
  ageGroupLabelsById: Map<string, string>;
}

function ParentEventCard({ card, setNamesById, ageGroupLabelsById }: ParentEventCardProps) {
  const eventLabel = `${card.eventDistance} ${STROKE_SHORT[card.eventStroke] ?? card.eventStroke}`;
  return (
    <article
      aria-label={`${eventLabel} event`}
      className="rounded-lg border border-border bg-background p-4 flex flex-col gap-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0">
          <h3 className="font-heading text-lg text-heading leading-tight">{eventLabel}</h3>
          {card.bestTimeString !== null && card.bestSwumOn !== null ? (
            <p className="text-xs text-text-secondary">
              Best{" "}
              <span
                className="font-semibold text-text tabular-nums"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {card.bestTimeString}
              </span>
              {card.bestMeetName !== null && (
                <>
                  {" · "}
                  <span>{card.bestMeetName}</span>
                </>
              )}
              {" · "}
              {formatMonthDay(card.bestSwumOn)}
            </p>
          ) : (
            <p className="text-xs text-text-secondary italic">No valid time yet</p>
          )}
        </div>
      </header>

      {card.bestTimeHundredths !== null && card.perSet.length > 0 && (
        <div className="flex flex-col gap-3">
          {card.perSet.map((chip) => (
            <ParentSetRow
              key={chip.setId}
              chip={chip}
              card={card}
              setNamesById={setNamesById}
              ageGroupLabelsById={ageGroupLabelsById}
            />
          ))}
        </div>
      )}

      {card.history.length > 0 && (
        <div className="flex flex-col gap-2 pt-3 border-t border-border">
          <p className="text-[10px] font-bold uppercase tracking-wider text-text-secondary">
            Meet history
          </p>
          <ul className="flex flex-col">
            {card.history.map((row) => (
              <li
                key={row.swimId}
                className="flex items-baseline justify-between gap-3 py-2 border-b border-border last:border-b-0 text-sm"
              >
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-text">{row.meetName ?? "Unknown meet"}</span>
                  <span className="text-xs text-text-secondary">
                    {formatMonthDay(row.swumOn)}
                    {row.isPb && <span className="text-accent font-semibold"> · PB</span>}
                    {row.newCutLabel !== null && (
                      <span className="text-accent font-semibold">
                        {" "}
                        · new {row.newCutLabel} cut
                      </span>
                    )}
                    {row.isDq && <span className="text-danger font-semibold"> · DQ</span>}
                  </span>
                </div>
                <span
                  className="tabular-nums font-semibold text-text"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {row.timeString}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

interface ParentSetRowProps {
  chip: TimesViewEventSetChip;
  card: TimesViewEventCard;
  setNamesById: Map<string, string>;
  ageGroupLabelsById: Map<string, string>;
}

function ParentSetRow({ chip, card, setNamesById, ageGroupLabelsById }: ParentSetRowProps) {
  const setName = setNamesById.get(chip.setId) ?? null;
  const ageGroupLabel = ageGroupLabelsById.get(chip.setId) ?? null;

  if (!chip.hasCut) {
    const setLabel = setName ?? "this set";
    const groupLabel = ageGroupLabel ?? card.course.toUpperCase();
    return (
      <div className="flex items-center gap-2 text-xs text-text-secondary">
        <span>
          No {setLabel} cut for {groupLabel}
        </span>
      </div>
    );
  }

  if (chip.setKind === "levels") {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center h-6 px-2 rounded-full bg-accent text-on-accent text-xs font-bold">
              {chip.reachedLevelName ?? "Below"}
            </span>
            <span className="text-xs text-text-secondary truncate">{setName}</span>
          </div>
          {chip.nextLevelName !== null && chip.secondsAwayToNext !== null && (
            <span className="text-sm font-semibold text-accent tabular-nums">
              {chip.secondsAwayToNext.toFixed(2)} s to {chip.nextLevelName}
            </span>
          )}
        </div>
        {chip.progressPercent !== null && (
          <div
            role="progressbar"
            aria-label={`Progress to ${chip.nextLevelName ?? "next cut"}`}
            aria-valuenow={Math.round(chip.progressPercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="relative h-2 rounded-full bg-section text-text-on-section"
          >
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-accent"
              style={{ width: `${chip.progressPercent}%` }}
            />
          </div>
        )}
        {chip.previousLevelCutString !== null && chip.nextLevelCutString !== null && (
          <div className="flex justify-between text-xs text-text-secondary tabular-nums">
            <span>
              {chip.reachedLevelName} {chip.previousLevelCutString}
            </span>
            <span>
              {chip.nextLevelName} {chip.nextLevelCutString}
            </span>
          </div>
        )}
      </div>
    );
  }

  // Qualifying set
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-xs text-text-secondary">{setName}</span>
      {chip.qualifiedLevelName !== null ? (
        <span className="inline-flex items-center h-6 px-2 rounded-full bg-accent text-on-accent text-xs font-bold">
          {chip.qualifiedLevelName} qualified
        </span>
      ) : chip.secondsAwayToQualify !== null && chip.qualifiedCutString !== null ? (
        <span className="font-semibold text-accent tabular-nums">
          {chip.secondsAwayToQualify.toFixed(2)} s to qualify
        </span>
      ) : null}
    </div>
  );
}
