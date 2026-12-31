import { useState } from "react";
import { leagueDisplayName, type MeetGroup } from "@swim-app/shared";

import LockIcon from "@/components/LockIcon";
import SearchField from "@/components/SearchField";
import { meetGroupLabel } from "@/lib/meetLabels";

import { swimmersInOrder, toggleGroup, type PickerSwimmer } from "./helpers";

interface SwimmerPickerProps {
  swimmers: PickerSwimmer[];
  groups: MeetGroup[];
  startDate: string;
  selectedIds: ReadonlySet<string>;
  // Swimmers with times at the meet, who can't be taken off it.
  lockedIds?: ReadonlySet<string>;
  // Listed before everyone else, such as the swimmers already on the meet.
  firstIds?: readonly string[];
  // "page" shortens a long list and wraps the groups. "dialog" lists everyone
  // and keeps the groups on one line, because the dialog scrolls.
  layout?: "page" | "dialog";
  onChange: (selectedIds: Set<string>) => void;
}

const FIRST_SHOWN = 8;
const NOBODY: ReadonlySet<string> = new Set();

// The search, group buttons and checklist behind "Who's swimming".
export default function SwimmerPicker({
  swimmers,
  groups,
  startDate,
  selectedIds,
  lockedIds = NOBODY,
  firstIds = [],
  layout = "page",
  onChange,
}: SwimmerPickerProps) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(layout === "dialog");

  const matches = swimmersInOrder(swimmers, query, lockedIds, firstIds);
  const isShortened =
    !showAll && query.trim() === "" && matches.length > FIRST_SHOWN;
  const shown = isShortened ? matches.slice(0, FIRST_SHOWN) : matches;

  const groupButtons = [
    { label: "Everyone", swimmerIds: swimmers.map((swimmer) => swimmer.id) },
    ...groups.map((group) => ({
      label: leagueDisplayName(group.league),
      swimmerIds: group.swimmerIds,
    })),
  ].filter((group) => group.swimmerIds.length > 0);

  function clubsOf(swimmerId: string): string {
    return groups
      .filter((group) => group.swimmerIds.includes(swimmerId))
      .map((group) => leagueDisplayName(group.league))
      .join(", ");
  }

  function toggle(swimmerIds: readonly string[]): void {
    onChange(toggleGroup(selectedIds, swimmerIds, lockedIds));
  }

  return (
    <div>
      <p className="text-sm text-text-secondary">
        Age groups use each swimmer&apos;s age on the meet date.
      </p>

      <SearchField
        label="Search swimmers"
        value={query}
        onChange={setQuery}
        shape="box"
        className="mt-3"
      />

      <div
        role="group"
        aria-label="Add a group"
        className={`mt-2.5 flex items-center gap-2 ${
          layout === "page"
            ? "flex-wrap"
            : "-mx-5 overflow-x-auto px-5 py-0.5 tablet:-mx-7 tablet:px-7"
        }`}
      >
        {layout === "page" && (
          <span className="text-sm text-text-secondary">Add a group:</span>
        )}
        {groupButtons.map((group) => (
          <button
            key={group.label}
            type="button"
            aria-pressed={group.swimmerIds.every((swimmerId) =>
              selectedIds.has(swimmerId),
            )}
            onClick={() => toggle(group.swimmerIds)}
            className="inline-flex h-11 flex-none items-center gap-1.5 rounded-full border border-border px-4 text-sm font-bold text-text transition-transform duration-150 active:scale-[0.97] aria-pressed:border-accent"
          >
            {layout === "dialog" && <span aria-hidden="true">+</span>}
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
            const isLocked = lockedIds.has(swimmer.id);
            const ageGroup = meetGroupLabel(swimmer, startDate);
            const clubs = clubsOf(swimmer.id);
            return (
              <li key={swimmer.id}>
                <label
                  className={`flex min-h-13 items-center gap-3 py-1.5 ${isLocked ? "" : "cursor-pointer"}`}
                >
                  <span className="relative flex h-6 w-6 flex-none">
                    <input
                      type="checkbox"
                      checked={isPicked}
                      disabled={isLocked}
                      onChange={() => toggle([swimmer.id])}
                      className="peer h-6 w-6 cursor-pointer appearance-none rounded-md border border-placeholder-border bg-background checked:border-accent checked:bg-accent disabled:cursor-default disabled:checked:border-text-secondary disabled:checked:bg-text-secondary"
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
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block break-words text-text ${isPicked ? "font-bold" : "font-medium"}`}
                    >
                      {swimmer.firstName} {swimmer.lastName}
                    </span>
                    {isLocked && (
                      <span className="flex items-center gap-1.5 text-xs text-text-secondary">
                        <LockIcon />
                        Has times at this meet
                      </span>
                    )}
                  </span>
                  {clubs !== "" && (
                    <span
                      className={`max-w-24 text-right text-xs text-text-secondary tablet:max-w-none ${
                        layout === "dialog" ? "hidden tablet:block" : ""
                      }`}
                    >
                      {clubs}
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
    </div>
  );
}
