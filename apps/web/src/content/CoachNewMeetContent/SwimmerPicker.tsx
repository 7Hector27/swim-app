import { useState } from "react";
import {
  leagueDisplayName,
  type CoachSwimmer,
  type League,
  type MeetGroup,
} from "@swim-app/shared";

import SearchField from "@/components/SearchField";
import { meetGroupLabel } from "@/lib/meetLabels";

import { swimmersInOrder, toggleGroup } from "./helpers";

interface SwimmerPickerProps {
  swimmers: CoachSwimmer[];
  groups: MeetGroup[];
  startDate: string;
  selectedIds: ReadonlySet<string>;
  onChange: (selectedIds: Set<string>) => void;
}

const FIRST_SHOWN = 8;

export default function SwimmerPicker({
  swimmers,
  groups,
  startDate,
  selectedIds,
  onChange,
}: SwimmerPickerProps) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);

  const matches = swimmersInOrder(swimmers, query);
  const isShortened =
    !showAll && query.trim() === "" && matches.length > FIRST_SHOWN;
  const shown = isShortened ? matches.slice(0, FIRST_SHOWN) : matches;

  const groupButtons = [
    ...groups.map((group) => ({
      label: leagueDisplayName(group.league),
      swimmerIds: group.swimmerIds,
    })),
    { label: "Everyone", swimmerIds: swimmers.map((swimmer) => swimmer.id) },
  ].filter((group) => group.swimmerIds.length > 0);

  function leaguesOf(swimmerId: string): League[] {
    return groups
      .filter((group) => group.swimmerIds.includes(swimmerId))
      .map((group) => group.league);
  }

  return (
    <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-7">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-2xl text-heading">Who&apos;s swimming</h2>
        <p
          aria-live="polite"
          className="flex-none text-sm font-bold text-accent"
        >
          {selectedIds.size} picked
        </p>
      </div>
      <p className="mt-1 text-sm text-text-secondary">
        Age groups use each swimmer&apos;s age on the meet date.
      </p>

      <SearchField
        label="Search swimmers"
        value={query}
        onChange={setQuery}
        shape="box"
        className="mt-3"
      />

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <span className="text-sm text-text-secondary">Add a group:</span>
        {groupButtons.map((group) => (
          <button
            key={group.label}
            type="button"
            aria-pressed={group.swimmerIds.every((swimmerId) =>
              selectedIds.has(swimmerId),
            )}
            onClick={() => onChange(toggleGroup(selectedIds, group.swimmerIds))}
            className="inline-flex h-11 items-center gap-1.5 rounded-full border border-border px-4 text-sm font-bold text-text transition-transform duration-150 active:scale-[0.97] aria-pressed:border-accent"
          >
            {group.label}
            <span className="font-semibold text-text-secondary">
              {group.swimmerIds.length}
            </span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="py-6 text-sm text-text-secondary">
          {swimmers.length === 0
            ? "No active swimmers yet."
            : `No swimmers match "${query.trim()}".`}
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {shown.map((swimmer) => {
            const isPicked = selectedIds.has(swimmer.id);
            const ageGroup = meetGroupLabel(swimmer, startDate);
            const leagues = leaguesOf(swimmer.id)
              .map(leagueDisplayName)
              .join(", ");
            return (
              <li key={swimmer.id}>
                <label className="flex min-h-13 cursor-pointer items-center gap-3 py-1.5">
                  <span className="relative flex h-6 w-6 flex-none">
                    <input
                      type="checkbox"
                      checked={isPicked}
                      onChange={() =>
                        onChange(toggleGroup(selectedIds, [swimmer.id]))
                      }
                      className="peer h-6 w-6 cursor-pointer appearance-none rounded-md border border-placeholder-border bg-background checked:border-accent checked:bg-accent"
                    />
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 hidden text-on-accent peer-checked:block"
                    >
                      <path
                        d="M7 12.5l3.5 3.5L17 9"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                  <span
                    className={`min-w-0 flex-1 break-words text-text ${isPicked ? "font-bold" : "font-medium"}`}
                  >
                    {swimmer.firstName} {swimmer.lastName}
                  </span>
                  {leagues !== "" && (
                    <span className="max-w-24 text-right text-xs text-text-secondary tablet:max-w-none">
                      {leagues}
                    </span>
                  )}
                  {ageGroup !== null && (
                    <span className="flex-none rounded-full bg-surface-soft px-2.5 py-0.5 text-xs font-bold text-text">
                      {ageGroup}
                    </span>
                  )}
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {isShortened && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="min-h-11 text-sm font-bold text-link"
        >
          Show all {matches.length}
        </button>
      )}
    </section>
  );
}
