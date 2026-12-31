"use client";

import {
  swimmerAgeGroups,
  type Sex,
  type StandardsAdminGridResponse,
  type StandardsAdminSetSummary,
} from "@swim-app/shared";

import FilterSelect from "@/components/FilterSelect";
import PillSwitch from "@/components/PillSwitch";
import type { FetchCoachStandardsGridResult } from "@/lib/api/coachStandards";
import { cutSetPublisher, longDateLabel } from "@/lib/meetLabels";
import { courseName, courseShort } from "@/lib/swimLabels";

import CutSetSelect from "./CutSetSelect";
import type { CutsPanelProps, CutsSelection } from "./cutsHelpers";
import CutsTable from "./CutsTable";
import CutsTiles from "./CutsTiles";
import { useMeetsFilters } from "./useMeetsFilters";

interface CutsBoardProps {
  sets: readonly StandardsAdminSetSummary[];
  selection: CutsSelection;
  gridResult: FetchCoachStandardsGridResult;
}

const SEX_OPTIONS: { value: Sex; label: string }[] = [
  { value: "female", label: "Girls" },
  { value: "male", label: "Boys" },
];

function CutsCard({
  grid,
  selection,
}: {
  grid: StandardsAdminGridResponse;
  selection: CutsSelection;
}) {
  const { set, ageGroup, course, sex } = selection;
  const title = `${sex === "female" ? "Girls" : "Boys"} ${ageGroup.label}, ${courseShort(course)}`;
  const description =
    grid.levels.length > 1
      ? "Every cut time for this group, slowest to fastest."
      : "The one cut time for each event.";
  const sharedCuts =
    ageGroup.standard.label === ageGroup.label
      ? ""
      : ` ${cutSetPublisher(set.name)} uses its ${ageGroup.standard.label} cuts for this age group.`;

  return (
    <section className="rounded-card border border-border bg-surface-raised p-4 tablet:px-6 tablet:py-7">
      <div className="mb-5 tablet:mb-3 tablet:px-2">
        <h2 className="text-2xl text-heading tablet:text-3xl">{title}</h2>
        <p className="mt-1.5 max-w-prose text-sm text-text-secondary">
          {description}
          {sharedCuts}
        </p>
      </div>
      {grid.rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-text-secondary">
          {set.name} has no cuts for this group. Try another course or age
          group.
        </p>
      ) : (
        <>
          <CutsTable grid={grid} caption={`${title} cut times`} />
          <CutsTiles grid={grid} />
        </>
      )}
      <p className="mt-3 text-xs text-text-secondary tablet:px-2">
        Cut times come from the published standards and can&apos;t be changed
        here.
      </p>
    </section>
  );
}

function CutsBoard({ sets, selection, gridResult }: CutsBoardProps) {
  const { change, chosen, isPending } = useMeetsFilters();
  const { set, ageGroup, course, sex } = selection;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <CutSetSelect
          sets={sets}
          value={chosen.set ?? set.key}
          onChange={(key) => change({ set: key })}
        />
        <span
          aria-hidden="true"
          className="mx-1 hidden h-6 w-px flex-none bg-border tablet:block"
        />
        {/* A new line on phones, below the cut set. */}
        <span aria-hidden="true" className="h-0 basis-full tablet:hidden" />
        <FilterSelect
          label="Age group"
          shape="box"
          value={chosen.ageGroup ?? ageGroup.key}
          options={swimmerAgeGroups(set.ageGroups).map((group) => ({
            value: group.key,
            label: `Age group: ${group.label}`,
          }))}
          onChange={(key) => change({ ageGroup: key })}
        />
        <FilterSelect
          label="Course"
          shape="box"
          value={chosen.course ?? course}
          options={(["scy", "scm", "lcm"] as const)
            .filter((option) => set.availableCourses.includes(option))
            .map((option) => ({
              value: option,
              label: courseShort(option),
              title: courseName(option),
            }))}
          onChange={(next) => change({ course: next })}
        />
        <PillSwitch
          label="Girls or boys"
          options={SEX_OPTIONS}
          value={chosen.sex === "male" || chosen.sex === "female" ? chosen.sex : sex}
          onChange={(next) => change({ sex: next })}
        />
        <p className="w-full text-sm text-text-secondary tablet:ml-auto tablet:w-auto">
          Valid {longDateLabel(set.validFrom)} to {longDateLabel(set.validTo)}
        </p>
      </div>

      <div
        aria-busy={isPending}
        className={`transition-opacity duration-150 ${isPending ? "opacity-60" : ""}`}
      >
        {gridResult.ok ? (
          <CutsCard grid={gridResult.data} selection={selection} />
        ) : (
          <LoadError />
        )}
      </div>
    </div>
  );
}

function LoadError() {
  return (
    <p className="text-sm text-text-secondary">
      Couldn&apos;t load this. Refresh to try again.
    </p>
  );
}

export default function CutsPanel({
  setsResult,
  selection,
  gridResult,
}: CutsPanelProps) {
  if (!setsResult.ok) return <LoadError />;
  if (selection === null || gridResult === null) {
    return (
      <p className="rounded-card border border-border bg-surface-raised p-6 text-text-secondary">
        No cut times loaded yet.
      </p>
    );
  }
  return (
    <CutsBoard
      sets={setsResult.data.sets}
      selection={selection}
      gridResult={gridResult}
    />
  );
}
