import type { Course } from "@swim-app/shared";

import FilterSelect from "@/components/FilterSelect";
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
    <div className="-mx-(--page-padding) flex max-w-[100vw] items-center gap-2 overflow-x-auto px-(--page-padding) py-1 tablet:mx-0 tablet:max-w-full tablet:items-start tablet:overflow-visible tablet:px-0">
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
          className={`h-6 w-px flex-none tablet:my-2.5 ${tone === "page" ? "bg-border" : "bg-divider-section"}`}
        />
      )}
      <div
        role="group"
        aria-label="Event"
        className="flex gap-2 tablet:min-w-0 tablet:flex-1 tablet:flex-wrap"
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
