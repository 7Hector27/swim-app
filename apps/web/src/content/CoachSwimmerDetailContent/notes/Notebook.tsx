"use client";

import { useState } from "react";
import type { TimelineFocus, TimelineNote } from "@swim-app/shared";

import type { SkillGroup } from "@/lib/skillGroups";
import { SECTION_HEADING } from "../cardStyles";
import { formatMonthName, formatWeekdayShort } from "../helpers";
import { SwimmerIcon } from "../icons";
import { OnlyYou } from "./FamilyView";
import NoteEntry from "./NoteEntry";
import {
  buildNotebook,
  changedFocuses,
  matchesSearch,
  type NotebookDay,
  type NotebookMonth,
} from "./notebookEntries";

interface NotebookProps {
  swimmerId: string;
  focuses: TimelineFocus[];
  notes: TimelineNote[];
  skillGroups: SkillGroup[];
  skillLabels: ReadonlyMap<string, string>;
  hasFamily: boolean;
  // Los Angeles date.
  today: string;
}

// Day, lane line, content.
const LANE_GRID =
  "grid grid-cols-[2rem_1.75rem_minmax(0,1fr)] gap-x-2 tablet:grid-cols-[3.25rem_2.5rem_minmax(0,1fr)] tablet:gap-x-3";

export default function Notebook({
  swimmerId,
  focuses,
  notes,
  skillGroups,
  skillLabels,
  hasFamily,
  today,
}: NotebookProps) {
  const [isSearching, setIsSearching] = useState(false);
  const [search, setSearch] = useState("");
  const [monthsShown, setMonthsShown] = useState(1);

  const hasSearch = search.trim() !== "";
  const matches = (item: TimelineNote | TimelineFocus) =>
    !hasSearch || matchesSearch(item, search, skillLabels);
  const months = buildNotebook(
    changedFocuses(focuses).filter(matches),
    notes.filter(matches),
  );
  // A search looks through every month at once.
  const visible = hasSearch ? months : months.slice(0, monthsShown);
  const nextMonth = months[visible.length];

  function monthLabel({ month }: NotebookMonth): string {
    return formatMonthName(`${month}-01`, month.slice(0, 4) !== today.slice(0, 4));
  }

  function handleToggleSearch() {
    setIsSearching((current) => !current);
    setSearch("");
  }

  return (
    <section aria-labelledby="notebook-heading" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 id="notebook-heading" className={SECTION_HEADING}>
            Notebook
          </h2>
          <OnlyYou />
        </div>
        <button
          type="button"
          aria-expanded={isSearching}
          aria-label={isSearching ? "Close search" : "Search the notebook"}
          onClick={handleToggleSearch}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface-raised text-heading transition-transform duration-150 ease-out active:scale-[0.97]"
        >
          <SwimmerIcon name={isSearching ? "close" : "search"} size={16} />
        </button>
      </div>
      {isSearching && (
        <input
          type="search"
          autoFocus
          aria-label="Search the notebook"
          placeholder="Search notes and skills"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="min-h-12 w-full rounded-full border border-border bg-surface-raised px-5 text-base text-text placeholder:text-text-secondary focus-visible:outline-2 focus-visible:outline-focus-ring"
        />
      )}

      {months.length === 0 ? (
        <p role="status" className="text-sm text-text-secondary">
          {hasSearch
            ? "Nothing in the notebook matches that."
            : "Nothing here yet. Notes you save show up by day."}
        </p>
      ) : (
        <div>
          {visible.map((month) => (
            <div key={month.month}>
              <div className={LANE_GRID}>
                <h3 className="col-span-3 pt-2 pb-1 font-heading text-base text-text-secondary">
                  {monthLabel(month)}
                </h3>
              </div>
              <ol>
                {month.days.map((day) => (
                  <DayRow
                    key={day.date}
                    day={day}
                    swimmerId={swimmerId}
                    skillGroups={skillGroups}
                    skillLabels={skillLabels}
                    hasFamily={hasFamily}
                  />
                ))}
              </ol>
            </div>
          ))}
          <div className={LANE_GRID}>
            <span />
            {/* The T at the end of a lane line. */}
            <span aria-hidden="true" className="relative flex min-h-11 justify-center">
              <span className="h-7 w-1 bg-ink" />
              <span className="absolute top-7 h-1 w-7 bg-ink" />
            </span>
            <div className="pt-1">
              {nextMonth !== undefined && (
                <button
                  type="button"
                  onClick={() => setMonthsShown((current) => current + 1)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-surface-raised px-5 text-sm font-bold text-heading transition-transform duration-150 ease-out active:scale-[0.97]"
                >
                  Show {monthLabel(nextMonth)}
                  <SwimmerIcon name="chevronDown" size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

interface DayRowProps extends Pick<
  NotebookProps,
  "swimmerId" | "skillGroups" | "skillLabels" | "hasFamily"
> {
  day: NotebookDay;
}

function DayRow({ day, swimmerId, skillGroups, skillLabels, hasFamily }: DayRowProps) {
  return (
    <li className={LANE_GRID}>
      <p className="text-right">
        <span className="block font-heading text-2xl leading-none font-bold text-heading">
          {Number(day.date.slice(8))}
        </span>
        <span className="text-xs text-text-secondary">{formatWeekdayShort(day.date)}</span>
      </p>
      <span aria-hidden="true" className="relative flex justify-center">
        <span className="w-1 bg-ink" />
        <span className="absolute top-2.5 h-1 w-3.5 bg-ink" />
      </span>
      <div className="flex min-w-0 flex-col gap-3 pb-7">
        {day.focuses.map((focus) => (
          <p
            key={focus.id}
            className="flex items-start gap-2.5 rounded-xl border border-dashed border-accent px-4 py-2.5 text-sm text-text-secondary"
          >
            <span className="mt-0.5 flex-none text-accent">
              <SwimmerIcon name="eye" size={16} />
            </span>
            <span className="min-w-0 break-words">
              <b className="text-accent">Focus set to {focus.body.replace(/\.$/, "")}.</b>{" "}
              {hasFamily && "The family sees this. "}From the {focus.groupName} evaluation.
            </span>
          </p>
        ))}
        {day.notes.length > 0 && (
          <ul className="flex flex-col gap-3">
            {day.notes.map((note) => (
              <NoteEntry
                key={note.id}
                swimmerId={swimmerId}
                note={note}
                skillGroups={skillGroups}
                skillLabels={skillLabels}
              />
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}
