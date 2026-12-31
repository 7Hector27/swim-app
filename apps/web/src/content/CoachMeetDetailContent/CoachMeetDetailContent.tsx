"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import type { MeetResultsResponse } from "@swim-app/shared";

import BackLink from "@/components/BackLink";
import CoachPageHeader from "@/components/CoachPageHeader";
import DeleteMeetDialog from "@/components/DeleteMeetDialog";
import EditMeetDialog from "@/components/EditMeetDialog";
import SearchField from "@/components/SearchField";
import { cutSetLabel, meetDatesLabel } from "@/lib/meetLabels";
import { courseShort } from "@/lib/swimLabels";

import ClosestToCutCard from "./ClosestToCutCard";
import { filterCards, type ResultFilter } from "./helpers";
import MeetHeaderPanel from "./MeetHeaderPanel";
import NewCutsCard from "./NewCutsCard";
import ResultFilters from "./ResultFilters";
import SwimmerResultCard from "./SwimmerResultCard";

interface CoachMeetDetailContentProps {
  results: MeetResultsResponse;
}

const EMPTY_FILTER: Record<ResultFilter, string> = {
  all: "",
  pbs: "No PBs at this meet yet.",
  new_cuts: "No new cuts at this meet yet.",
  dq: "No DQs at this meet.",
};

export default function CoachMeetDetailContent({
  results,
}: CoachMeetDetailContentProps) {
  const { meet, summary, swimmers: cards, closestToCut } = results;
  const router = useRouter();
  const [filter, setFilter] = useState<ResultFilter>("all");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);

  const shown = filterCards(cards, filter, query);
  const hasSidePanel = summary.newCutCount > 0 || closestToCut.length > 0;

  function emptyMessage(): string {
    if (cards.length === 0) {
      return "No times saved yet. Use Enter times to start.";
    }
    if (query.trim() !== "") return `No swimmers match "${query.trim()}".`;
    return EMPTY_FILTER[filter];
  }

  return (
    <main id="main-content" className="flex-1 pb-tab-safe">
      <CoachPageHeader
        backLink={<BackLink href="/coach/meets">Meets</BackLink>}
        title={meet.name}
        meta={[
          meetDatesLabel(meet.startDate, meet.endDate),
          courseShort(meet.course),
          cutSetLabel(meet.standardSetName),
        ].join(", ")}
        rightSlot={
          <MeetHeaderPanel
            meetId={meet.id}
            summary={summary}
            onEdit={() => setDialog("edit")}
          />
        }
      />

      <div
        className={`mx-auto grid max-w-content items-start gap-4 px-page pt-4 pb-16 tablet:pb-24 desktop:gap-6 ${
          hasSidePanel ? "desktop:grid-cols-[minmax(0,1fr)_20rem]" : ""
        }`}
      >
        {/* First on phones, beside the results on desktop. */}
        {hasSidePanel && (
          <aside
            aria-label="Meet highlights"
            className="grid min-w-0 gap-3.5 desktop:col-start-2 desktop:row-start-1"
          >
            <NewCutsCard cards={cards} />
            <ClosestToCutCard swims={closestToCut} />
          </aside>
        )}

        <section
          aria-labelledby="meet-results"
          className="min-w-0 desktop:col-start-1 desktop:row-start-1"
        >
          <div className="flex flex-col gap-3 tablet:flex-row tablet:items-center">
            <h2
              id="meet-results"
              className="flex-none text-2xl text-heading tablet:mr-auto"
            >
              Results
            </h2>
            <ResultFilters
              value={filter}
              swimmerCount={cards.length}
              onChange={setFilter}
            />
            <SearchField
              label="Search swimmers"
              value={query}
              onChange={setQuery}
              className="w-full tablet:max-w-68"
            />
          </div>
          <p className="mt-2.5 text-sm text-text-secondary">
            Each swim is compared with that swimmer&apos;s best in the same
            event and course.
          </p>

          {shown.length === 0 ? (
            <p className="mt-3 rounded-card border border-border bg-surface-raised p-6 text-text-secondary">
              {emptyMessage()}
            </p>
          ) : (
            <ul className="mt-3 flex flex-col gap-3.5">
              {shown.map((card) => (
                <li key={card.swimmerId}>
                  <SwimmerResultCard meetId={meet.id} card={card} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {dialog === "edit" && (
        <EditMeetDialog
          meet={{ ...meet, ...summary }}
          onClose={closeDialog}
          onDelete={() => setDialog("delete")}
        />
      )}
      {dialog === "delete" && (
        <DeleteMeetDialog
          meet={{ ...meet, swimCount: summary.swimCount }}
          onClose={closeDialog}
          onDeleted={() => router.push("/coach/meets")}
        />
      )}
    </main>
  );
}
