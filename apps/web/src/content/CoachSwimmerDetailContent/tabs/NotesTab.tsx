"use client";

import { useState } from "react";
import type { CategoriesResponse, TimelineResponse } from "@swim-app/shared";

import InlineError from "@/components/InlineError";
import { buildSkillGroups } from "@/lib/skillGroups";
import { CARD, SECTION_HEADING } from "../cardStyles";
import SwimmerIcon from "../SwimmerIcon";
import NoteForm, { type SavedNote } from "../notes/NoteForm";
import NotesList from "../notes/NotesList";
import { NO_FILTERS, buildEntries, type NoteFilters } from "../notes/noteViews";

interface NotesTabProps {
  swimmer: { id: string; hasFamily: boolean };
  // Null means the fetch failed, which must never look like "none yet".
  categories: CategoriesResponse | null;
  timeline: TimelineResponse | null;
}

export default function NotesTab({ swimmer, categories, timeline }: NotesTabProps) {
  const [filters, setFilters] = useState<NoteFilters>(NO_FILTERS);
  // The notes listed when the last one was saved. Whatever isn't among them
  // slides in. Null once a filter changes, so filtering never animates.
  const [idsBeforeSave, setIdsBeforeSave] = useState<ReadonlySet<string> | null>(null);
  const { labels, groups } = buildSkillGroups(categories ?? []);
  const entries = buildEntries(timeline ?? [], categories ?? [], labels);

  function handleFiltersChange(next: NoteFilters) {
    setFilters(next);
    setIdsBeforeSave(null);
  }

  // Drops only the filters that would hide the note that was just written.
  function handleSaved(saved: SavedNote) {
    setIdsBeforeSave(new Set(entries.map((entry) => entry.item.id)));
    setFilters((current) => ({
      audience: current.audience === "family" ? "all" : current.audience,
      noteType: current.noteType === saved.noteType ? current.noteType : "all",
      skillId: current.skillId === saved.skillId ? current.skillId : null,
    }));
  }

  return (
    <section aria-labelledby="notes-heading" className={`${CARD} flex flex-col gap-5`}>
      <div className="flex flex-col gap-x-4 gap-y-1 tablet:flex-row tablet:items-baseline tablet:justify-between">
        <div className="flex items-baseline gap-2">
          <h2 id="notes-heading" className={SECTION_HEADING}>
            Notes
          </h2>
          {timeline !== null && (
            <span className="text-sm text-text-secondary tabular-nums">{entries.length}</span>
          )}
        </div>
        <p className="flex items-start gap-1.5 text-sm text-text-secondary">
          <span className="mt-0.5 flex-none">
            <SwimmerIcon name="lock" size={14} />
          </span>
          Only you see notes. Families see the coaching priority.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <NoteForm swimmerId={swimmer.id} skillGroups={groups} onSaved={handleSaved} />
        {categories === null && (
          <p className="text-sm text-text-secondary">
            Couldn&rsquo;t load skills, so notes can&rsquo;t be linked to one right now.
          </p>
        )}
      </div>

      {timeline === null ? (
        <InlineError message="Couldn't load notes." reloadOnRetry />
      ) : (
        <NotesList
          swimmerId={swimmer.id}
          hasFamily={swimmer.hasFamily}
          entries={entries}
          skillGroups={groups}
          skillLabels={labels}
          filters={filters}
          onFiltersChange={handleFiltersChange}
          isJustSaved={(entry) => idsBeforeSave !== null && !idsBeforeSave.has(entry.item.id)}
        />
      )}
    </section>
  );
}
