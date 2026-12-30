"use client";

import type { CategoriesResponse, TimelineResponse } from "@swim-app/shared";

import AddNoteForm from "@/components/AddNoteForm";
import InlineError from "@/components/InlineError";
import SwimmerTimeline from "../SwimmerTimeline";

interface NotesTabProps {
  swimmerId: string;
  categories: CategoriesResponse;
  timelineItems: TimelineResponse;
  timelineFailed: boolean;
  categoriesFailed: boolean;
}

export default function NotesTab({
  swimmerId,
  categories,
  timelineItems,
  timelineFailed,
  categoriesFailed,
}: NotesTabProps) {
  return (
    <div className="flex flex-col gap-6">
      {categoriesFailed ? (
        <section
          className="flex flex-col gap-3"
          data-testid="coach-detail-addnote-section"
        >
          <InlineError
            message="Couldn't load skill categories; note targeting is disabled."
            reloadOnRetry
          />
        </section>
      ) : (
        <AddNoteForm swimmerId={swimmerId} categories={categories} />
      )}

      {timelineFailed ? (
        <section aria-label="Notes" data-testid="coach-detail-timeline-section">
          <InlineError message="Couldn't load notes." reloadOnRetry />
        </section>
      ) : (
        <SwimmerTimeline swimmerId={swimmerId} items={timelineItems} categories={categories} />
      )}
    </div>
  );
}
