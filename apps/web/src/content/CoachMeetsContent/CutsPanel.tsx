"use client";

import {
  SexSchema,
  swimmerAgeGroups,
  type Sex,
  type StandardsAdminSetSummary,
} from "@swim-app/shared";

import FilterSelect from "@/components/FilterSelect";
import PillSwitch from "@/components/PillSwitch";
import { longDateLabel } from "@/lib/meetLabels";
import { courseName, courseShort } from "@/lib/swimLabels";

import AgeGroupCutsCards from "./AgeGroupCutsCards";
import CutSetSelect from "./CutSetSelect";
import type { CutsPanelProps, CutsResult, CutsSelection } from "./cutsHelpers";
import LevelCutsCard from "./LevelCutsCard";
import { useMeetsFilters } from "./useMeetsFilters";

interface CutsBoardProps {
  sets: readonly StandardsAdminSetSummary[];
  selection: CutsSelection;
  cuts: CutsResult;
}

const SEX_OPTIONS: { value: Sex; label: string }[] = [
  { value: "female", label: "Girls" },
  { value: "male", label: "Boys" },
];

function CutsCards({
  selection,
  cuts,
  sex,
}: {
  selection: CutsSelection;
  cuts: CutsResult;
  sex: Sex;
}) {
  if (!cuts.result.ok) return <LoadError />;
  return cuts.kind === "qualifying" ? (
    <AgeGroupCutsCards cuts={cuts.result.data} phoneSex={sex} />
  ) : (
    <LevelCutsCard grid={cuts.result.data} selection={selection} />
  );
}

function CutsBoard({ sets, selection, cuts }: CutsBoardProps) {
  const { change, chosen, isPending } = useMeetsFilters();
  const { set, ageGroup, course } = selection;
  const sex = SexSchema.safeParse(chosen.sex).data ?? selection.sex;
  const showsAllAges = cuts.kind === "qualifying";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <CutSetSelect
          sets={sets}
          value={chosen.set ?? set.key}
          onChange={(key) => change({ set: key })}
        />
        {!showsAllAges && (
          <>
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
          </>
        )}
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
        {/* With every age group shown, wide screens fit both tables. */}
        <div className={showsAllAges ? "tablet:hidden" : ""}>
          <PillSwitch
            label="Girls or boys"
            options={SEX_OPTIONS}
            value={sex}
            onChange={(next) => change({ sex: next })}
          />
        </div>
        <p className="w-full text-sm text-text-secondary tablet:ml-auto tablet:w-auto">
          Valid {longDateLabel(set.validFrom)} to {longDateLabel(set.validTo)}
        </p>
      </div>

      <div
        aria-busy={isPending}
        className={`transition-opacity duration-150 ${isPending ? "opacity-60" : ""}`}
      >
        <CutsCards selection={selection} cuts={cuts} sex={sex} />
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

export default function CutsPanel({ setsResult, shown }: CutsPanelProps) {
  if (!setsResult.ok) return <LoadError />;
  if (shown === null) {
    return (
      <p className="rounded-card border border-border bg-surface-raised p-6 text-text-secondary">
        No cut times loaded yet.
      </p>
    );
  }
  return (
    <CutsBoard
      sets={setsResult.data.sets}
      selection={shown.selection}
      cuts={shown.cuts}
    />
  );
}
