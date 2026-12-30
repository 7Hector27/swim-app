"use client";

import { useState } from "react";

import { NOTE_TYPES } from "@/lib/noteTypes";
import type { SkillGroup } from "@/lib/skillGroups";
import { PRESS } from "../cardStyles";
import { formatLongDay } from "../helpers";
import SwimmerIcon from "../SwimmerIcon";
import PillSelect from "../PillSelect";
import AudienceSwitch from "./AudienceSwitch";
import NoteRow from "./NoteRow";
import PriorityRow from "./PriorityRow";
import SkillTag from "./SkillTag";
import {
  MIN_VISIBLE_NOTES,
  NO_FILTERS,
  countByAudience,
  groupByDay,
  matchesFilters,
  visibleDays,
  type NoteFilters,
  type NoteTypeFilter,
  type NotesEntry,
} from "./noteViews";

interface NotesListProps {
  swimmerId: string;
  hasFamily: boolean;
  entries: NotesEntry[];
  skillGroups: SkillGroup[];
  skillLabels: ReadonlyMap<string, string>;
  filters: NoteFilters;
  onFiltersChange: (filters: NoteFilters) => void;
  isJustSaved: (entry: NotesEntry) => boolean;
}

const TYPE_OPTIONS: { value: NoteTypeFilter; label: string }[] = [
  { value: "all", label: "All types" },
  ...NOTE_TYPES,
];

const OUTLINE_BUTTON = `${PRESS} inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border px-5 text-sm font-bold text-heading`;

export default function NotesList({
  swimmerId,
  hasFamily,
  entries,
  skillGroups,
  skillLabels,
  filters,
  onFiltersChange,
  isJustSaved,
}: NotesListProps) {
  const [minimumShown, setMinimumShown] = useState(MIN_VISIBLE_NOTES);

  const days = groupByDay(entries.filter((entry) => matchesFilters(entry, filters)));
  const visible = visibleDays(days, minimumShown);
  const shownCount = visible.reduce((total, day) => total + day.entries.length, 0);
  const activeSkillLabel =
    filters.skillId === null ? undefined : skillLabels.get(filters.skillId);

  if (entries.length === 0) {
    return (
      <p className="text-sm text-text-secondary">
        Nothing here yet. Notes you save show up by day.
      </p>
    );
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AudienceSwitch
          value={filters.audience}
          counts={countByAudience(entries, filters)}
          onChange={(audience) => onFiltersChange({ ...filters, audience })}
        />
        <div className="flex flex-wrap items-center gap-2">
          {activeSkillLabel !== undefined && (
            <button
              type="button"
              aria-label={`Stop showing only ${activeSkillLabel}`}
              onClick={() => onFiltersChange({ ...filters, skillId: null })}
              className={`${PRESS} inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink px-4 text-left text-sm font-bold text-background`}
            >
              {activeSkillLabel}
              <SwimmerIcon name="close" size={14} />
            </button>
          )}
          <PillSelect
            label="Filter by type"
            tone="soft"
            options={TYPE_OPTIONS}
            value={filters.noteType}
            onChange={(noteType) => onFiltersChange({ ...filters, noteType })}
          />
        </div>
      </div>

      {days.length === 0 ? (
        <div role="status" className="flex flex-col items-start gap-3">
          <p className="text-sm text-text-secondary">
            {filters.audience === "family" && filters.noteType !== "all"
              ? "Coaching priorities don't have a type."
              : "Nothing matches these filters."}
          </p>
          <button
            type="button"
            onClick={() => onFiltersChange(NO_FILTERS)}
            className={OUTLINE_BUTTON}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <ol className="flex flex-col gap-6">
          {visible.map((day) => (
            <li key={day.date}>
              <h3 className="mb-2 flex items-center gap-3 font-heading text-base text-heading after:h-px after:flex-1 after:bg-border">
                {formatLongDay(day.date)}
              </h3>
              <ul className="flex flex-col gap-1">{day.entries.map(renderEntry)}</ul>
            </li>
          ))}
        </ol>
      )}

      {visible.length < days.length && (
        <button
          type="button"
          onClick={() => setMinimumShown(shownCount + MIN_VISIBLE_NOTES)}
          className={`${OUTLINE_BUTTON} self-center`}
        >
          Show older notes
          <SwimmerIcon name="chevronDown" size={14} />
        </button>
      )}
    </>
  );

  function renderEntry(entry: NotesEntry) {
    const { item, skillId, isFamilyVisible } = entry;
    const skillLabel = skillId === null ? undefined : skillLabels.get(skillId);
    const isActive = filters.skillId === skillId;
    const skillTag = skillLabel !== undefined && (
      <SkillTag
        label={skillLabel}
        isActive={isActive}
        onToggle={() => onFiltersChange({ ...filters, skillId: isActive ? null : skillId })}
      />
    );
    return item.type === "focus" ? (
      <PriorityRow
        key={item.id}
        swimmerId={swimmerId}
        priority={item}
        hasFamily={hasFamily}
        isFamilyVisible={isFamilyVisible}
        skillTag={skillTag}
      />
    ) : (
      <NoteRow
        key={item.id}
        swimmerId={swimmerId}
        note={item}
        skillGroups={skillGroups}
        skillTag={skillTag}
        isJustSaved={isJustSaved(entry)}
      />
    );
  }
}
