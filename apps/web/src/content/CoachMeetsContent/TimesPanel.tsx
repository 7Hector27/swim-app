"use client";

import Link from "next/link";
import {
  TimesBoardRangeSchema,
  type CoachTimesBoardResponse,
} from "@swim-app/shared";

import PillSwitch from "@/components/PillSwitch";
import type { FetchCoachTimesBoardResult } from "@/lib/api/coachTimesBoard";

import CutSetSelect from "./CutSetSelect";
import SwimmerTimesCard from "./SwimmerTimesCard";
import TeamProgressCard from "./TeamProgressCard";
import TimesSideCards from "./TimesSideCards";
import { useMeetsFilters } from "./useMeetsFilters";

interface TimesPanelProps {
  result: FetchCoachTimesBoardResult;
  todayIso: string;
}

interface TimesBoardProps {
  data: CoachTimesBoardResponse;
  todayIso: string;
}

function TimesBoard({ data, todayIso }: TimesBoardProps) {
  const { change, chosen, hrefWith, isPending } = useMeetsFilters();
  const { filters, set } = data;

  if (set === null) {
    return (
      <p className="rounded-card border border-border bg-surface-raised p-6 text-text-secondary">
        No cut times are valid today, so there is nothing to compare with.
      </p>
    );
  }

  const league = filters.leagues.find((option) => option.key === chosen.league);
  const setKey = chosen.set ?? set.key;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-start gap-3 tablet:flex-row tablet:flex-wrap tablet:items-center">
        <PillSwitch
          label="Swimmers"
          options={filters.leagues.map((option) => ({
            value: option.key,
            label: option.label,
            disabled:
              option.swimmerCount === 0 && option.key !== filters.selectedLeague,
          }))}
          value={league?.key ?? filters.selectedLeague}
          onChange={(key) => change({ league: key })}
        />
        <CutSetSelect
          sets={filters.standardSets}
          value={setKey}
          onChange={(key) => change({ set: key })}
        />
        <Link
          href={hrefWith({ tab: "cuts", set: setKey })}
          className="inline-flex min-h-11 items-center text-sm font-bold text-link hover:text-link-hover tablet:ml-auto"
        >
          See the cut times
        </Link>
      </div>

      <div
        aria-busy={isPending}
        className={`flex flex-col gap-4 transition-opacity duration-150 ${isPending ? "opacity-60" : ""}`}
      >
        <TeamProgressCard
          summary={data.summary}
          range={
            TimesBoardRangeSchema.safeParse(chosen.range).data ??
            filters.selectedRange
          }
          onRangeChange={(range) => change({ range })}
        />
        <div className="grid grid-cols-1 items-start gap-4 desktop:grid-cols-[minmax(0,1fr)_20rem] desktop:gap-6">
          <SwimmerTimesCard
            bests={data.bests}
            ageGroups={data.ageGroups}
            todayIso={todayIso}
          />
          <TimesSideCards
            recentNewCuts={data.recentNewCuts}
            agingUpSoon={data.agingUpSoon}
            todayIso={todayIso}
          />
        </div>
      </div>
    </div>
  );
}

export default function TimesPanel({ result, todayIso }: TimesPanelProps) {
  if (!result.ok) {
    return (
      <p className="text-sm text-text-secondary">
        Couldn&apos;t load this. Refresh to try again.
      </p>
    );
  }
  return <TimesBoard data={result.data} todayIso={todayIso} />;
}
