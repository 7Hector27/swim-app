"use client";

import { useState } from "react";
import type {
  CategoriesResponse,
  CoachSwimmerNextLesson,
  TimelineResponse,
} from "@swim-app/shared";

import InlineError from "@/components/InlineError";
import SegmentedControl from "@/components/SegmentedControl";
import { buildSkillGroups } from "@/lib/skillGroups";
import BeforeLesson from "../notes/BeforeLesson";
import FamilyView from "../notes/FamilyView";
import NoteForm from "../notes/NoteForm";
import Notebook from "../notes/Notebook";
import { beforeLessonTitle, splitTimeline } from "../notes/notebookEntries";

interface NotesTabProps {
  swimmer: { id: string; nextLesson: CoachSwimmerNextLesson | null; hasFamily: boolean };
  // Null means the fetch failed, which must never look like "none yet".
  categories: CategoriesResponse | null;
  timeline: TimelineResponse | null;
  // Los Angeles date.
  today: string;
}

type Viewer = "you" | "family";

const VIEWERS: { value: Viewer; label: string }[] = [
  { value: "you", label: "You" },
  { value: "family", label: "The family" },
];

export default function NotesTab({ swimmer, categories, timeline, today }: NotesTabProps) {
  const [viewer, setViewer] = useState<Viewer>("you");
  const { labels, groups } = buildSkillGroups(categories ?? []);
  const { focuses, notes } = splitTimeline(timeline ?? []);
  const currentFocus = focuses[0];

  return (
    <>
      <div className="flex items-center justify-between gap-3 tablet:justify-end">
        <span aria-hidden="true" className="text-sm text-text-secondary">
          See this page as
        </span>
        <SegmentedControl
          name="notes-viewer"
          legend="See this page as"
          visuallyHiddenLegend
          options={VIEWERS}
          value={viewer}
          onChange={setViewer}
        />
      </div>

      {timeline === null && <InlineError message="Couldn't load notes." reloadOnRetry />}

      {viewer === "family" ? (
        timeline !== null && (
          <FamilyView focus={currentFocus} hasFamily={swimmer.hasFamily} />
        )
      ) : (
        <>
          {timeline !== null && (
            <BeforeLesson
              title={beforeLessonTitle(swimmer.nextLesson, today)}
              focus={currentFocus}
              lastNote={notes[0]}
              hasFamily={swimmer.hasFamily}
            />
          )}
          <div className="flex flex-col gap-2">
            <NoteForm swimmerId={swimmer.id} skillGroups={groups} />
            {categories === null && (
              <p className="text-sm text-text-secondary">
                Couldn&rsquo;t load skills, so notes can&rsquo;t be linked to one right now.
              </p>
            )}
          </div>
          {timeline !== null && (
            <Notebook
              swimmerId={swimmer.id}
              focuses={focuses}
              notes={notes}
              skillGroups={groups}
              skillLabels={labels}
              hasFamily={swimmer.hasFamily}
              today={today}
            />
          )}
        </>
      )}
    </>
  );
}
