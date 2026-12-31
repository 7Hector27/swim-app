import { useMemo, useState } from "react";
import type { TimesBoardAgeGroup, TimesBoardBest } from "@swim-app/shared";

import FilterSelect from "@/components/FilterSelect";
import PillSwitch from "@/components/PillSwitch";
import SearchField from "@/components/SearchField";

import BestTimesList from "./BestTimesList";
import ClosestToCutList from "./ClosestToCutList";
import {
  ALL,
  ROWS_PER_PAGE,
  closestRows,
  filterRows,
  rankBests,
  resolveBestFilters,
  resolveClosestFilters,
  searchRows,
  type TimesFilters,
} from "./timesHelpers";

type View = "closest" | "best";

interface SwimmerTimesCardProps {
  bests: readonly TimesBoardBest[];
  ageGroups: readonly TimesBoardAgeGroup[];
  todayIso: string;
}

const VIEWS: { value: View; label: string }[] = [
  { value: "closest", label: "Closest to a cut" },
  { value: "best", label: "Best times" },
];

export default function SwimmerTimesCard({
  bests,
  ageGroups,
  todayIso,
}: SwimmerTimesCardProps) {
  const [view, setView] = useState<View>("closest");
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState(1);
  const [wanted, setWanted] = useState<Record<View, TimesFilters>>({
    closest: { ageGroup: ALL, course: "scy", event: ALL },
    best: { ageGroup: "", course: "scy", event: "" },
  });

  const closest = useMemo(() => closestRows(bests), [bests]);
  const isClosest = view === "closest";
  const filters = isClosest
    ? resolveClosestFilters(closest, ageGroups, wanted.closest)
    : resolveBestFilters(bests, ageGroups, wanted.best);
  const closestShown = isClosest
    ? searchRows(filterRows(closest, filters), query)
    : [];
  // Ranked before the search, so a swimmer keeps their place in the group.
  const bestShown = isClosest
    ? []
    : searchRows(rankBests(filterRows(bests, filters)), query);

  const total = isClosest ? closestShown.length : bestShown.length;
  const shown = {
    desktop: Math.min(total, pages * ROWS_PER_PAGE.desktop),
    phone: Math.min(total, pages * ROWS_PER_PAGE.phone),
  };
  const eventLabel = filters.events.find(
    (option) => option.value === filters.event,
  )?.label;

  function changeFilter(change: Partial<TimesFilters>) {
    const { ageGroup, course, event } = filters;
    setWanted((current) => ({
      ...current,
      [view]: { ageGroup, course, event, ...change },
    }));
    setPages(1);
  }

  return (
    <section
      aria-labelledby="swimmer-times-heading"
      className="min-w-0 rounded-card border border-border bg-surface-raised p-4 tablet:p-6"
    >
      <div className="flex flex-col gap-3 tablet:flex-row tablet:items-start tablet:justify-between">
        <div>
          <h2 id="swimmer-times-heading" className="text-2xl text-heading">
            {isClosest ? "Closest to a cut" : "Best times"}
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            {isClosest ? (
              <>
                Smallest gap first.{" "}
                <span className="tablet:hidden">Tap</span>
                <span className="hidden tablet:inline">Click</span> a swimmer
                for their times.
              </>
            ) : (
              "Each swimmer's fastest swim in this event, fastest first."
            )}
          </p>
        </div>
        <PillSwitch
          label="Show"
          tone="soft"
          options={VIEWS}
          value={view}
          onChange={(next) => {
            setView(next);
            setPages(1);
          }}
        />
      </div>

      {bests.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-border p-4 text-sm text-text-secondary">
          No times yet. Record times at a meet to fill this list.
        </p>
      ) : (
        <>
          <div className="my-4 flex flex-wrap gap-2">
            <FilterSelect
              label="Age group"
              shape="box"
              value={filters.ageGroup}
              options={filters.ageGroups}
              onChange={(ageGroup) => changeFilter({ ageGroup })}
            />
            <FilterSelect
              label="Course"
              shape="box"
              value={filters.course}
              options={filters.courses}
              onChange={(course) => changeFilter({ course })}
            />
            <FilterSelect
              label="Event"
              shape="box"
              value={filters.event}
              options={filters.events}
              onChange={(event) => changeFilter({ event })}
            />
            <SearchField
              label="Search swimmers"
              shape="box"
              value={query}
              onChange={(next) => {
                setQuery(next);
                setPages(1);
              }}
              className="w-full tablet:w-auto tablet:min-w-52 tablet:flex-1"
            />
          </div>

          {total === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-sm text-text-secondary">
              {query.trim() !== ""
                ? `No swimmers match "${query.trim()}" here.`
                : "Nobody has a cut left to reach here."}
            </p>
          ) : (
            <>
              {isClosest ? (
                <ClosestToCutList rows={closestShown} shown={shown} />
              ) : (
                <BestTimesList
                  rows={bestShown}
                  shown={shown}
                  todayIso={todayIso}
                />
              )}
              <div className="mt-4 flex min-h-11 items-center justify-between gap-3">
                <p className="text-sm text-text-secondary">
                  <span className="hidden tablet:inline">
                    Showing {shown.desktop} of {total}
                    {!isClosest &&
                      query.trim() === "" &&
                      ` ${total === 1 ? "swimmer" : "swimmers"} with a time in the ${eventLabel} in this age group and course`}
                  </span>
                  <span className="tablet:hidden">
                    Showing {shown.phone} of {total}
                  </span>
                </p>
                {shown.phone < total && (
                  <button
                    type="button"
                    onClick={() => setPages((current) => current + 1)}
                    className={`${shown.desktop < total ? "" : "tablet:hidden"} min-h-11 flex-none rounded-full border border-border px-5 text-sm font-bold text-text transition-[color,scale] duration-150 hover:text-accent active:scale-[0.97]`}
                  >
                    Show more
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
