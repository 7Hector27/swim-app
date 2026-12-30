import type { Course } from "@swim-app/shared";

import { groupKey, groupLabel } from "@/lib/leaderboardLabels";
import {
  courseName,
  courseShort,
  eventKeyOf,
  eventName,
} from "@/lib/swimLabels";

import type { LeaderboardSelection } from "./useLeaderboardSelection";

interface LeaderboardFiltersProps {
  selection: LeaderboardSelection;
  // The surface the filters sit on.
  tone: "page" | "section";
  // Always show the course picker, even with one course to pick.
  alwaysShowCourse?: boolean;
}

interface FilterSelectProps {
  label: string;
  value: string;
  options: { value: string; label: string; title?: string }[];
  tone: "page" | "section";
  onChange: (value: string) => void;
}

const SELECT_TONES = {
  page: "border-border bg-surface-raised text-text",
  section: "border-text-secondary-on-section bg-section text-text-on-section",
} as const;

const CHIP_TONES = {
  page: {
    active: "border-accent bg-accent text-on-accent",
    idle: "border-transparent bg-surface-soft text-text",
  },
  section: {
    active: "border-accent-on-section bg-accent-on-section text-medal-ink",
    idle: "border-divider-section text-text-secondary-on-section",
  },
} as const;

function FilterSelect({
  label,
  value,
  options,
  tone,
  onChange,
}: FilterSelectProps) {
  return (
    <span className="relative flex-none">
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`${SELECT_TONES[tone]} h-11 cursor-pointer appearance-none rounded-full border pr-9 pl-4 text-sm font-bold`}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} title={option.title}>
            {option.label}
          </option>
        ))}
      </select>
      <svg
        width="12"
        height="8"
        viewBox="0 0 12 8"
        fill="none"
        aria-hidden="true"
        className={`pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 ${
          tone === "page" ? "text-text" : "text-text-on-section"
        }`}
      >
        <path
          d="M1 1.5l5 5 5-5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

export default function LeaderboardFilters({
  selection,
  tone,
  alwaysShowCourse = false,
}: LeaderboardFiltersProps) {
  const { course, courses, group, groups, events, list } = selection;
  const showCourse =
    courses.length > 1 || (alwaysShowCourse && courses.length > 0);
  const showGroup = groups.length > 0;

  return (
    <div className="-mx-(--page-padding) flex max-w-[100vw] items-center gap-2 overflow-x-auto px-(--page-padding) py-1 tablet:mx-0 tablet:max-w-full tablet:flex-wrap tablet:overflow-visible tablet:px-0">
      {showCourse && (
        <FilterSelect
          label="Course"
          tone={tone}
          value={course}
          options={courses.map((option) => ({
            value: option,
            label: courseShort(option),
            title: courseName(option),
          }))}
          onChange={(value) => selection.setCourse(value as Course)}
        />
      )}
      {showGroup && (
        <FilterSelect
          label="Age group"
          tone={tone}
          value={group}
          options={groups.map((option) => ({
            value: groupKey(option),
            label: groupLabel(option),
          }))}
          onChange={selection.setGroup}
        />
      )}
      {(showCourse || showGroup) && events.length > 0 && (
        <span
          aria-hidden="true"
          className={`h-6 w-px flex-none ${tone === "page" ? "bg-border" : "bg-divider-section"}`}
        />
      )}
      <div
        role="group"
        aria-label="Event"
        className="flex gap-2 tablet:flex-wrap"
      >
        {events.map((option) => {
          const isActive = option === list;
          return (
            <button
              key={eventKeyOf(option)}
              type="button"
              aria-pressed={isActive}
              onClick={() => selection.setEvent(eventKeyOf(option))}
              className={`${CHIP_TONES[tone][isActive ? "active" : "idle"]} h-11 flex-none rounded-full border px-4 text-sm font-bold whitespace-nowrap transition-transform duration-150 active:scale-[0.97]`}
            >
              {eventName(option)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
