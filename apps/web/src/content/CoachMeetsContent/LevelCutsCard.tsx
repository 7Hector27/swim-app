import type { StandardsAdminGridResponse } from "@swim-app/shared";

import { cutSetPublisher } from "@/lib/meetLabels";
import { courseShort } from "@/lib/swimLabels";

import { levelsCutsGrid, type CutsSelection } from "./cutsHelpers";
import CutsTable from "./CutsTable";
import CutsTiles from "./CutsTiles";
import ReadOnlyCutsNote from "./ReadOnlyCutsNote";

interface LevelCutsCardProps {
  grid: StandardsAdminGridResponse;
  selection: CutsSelection;
}

// One age group's cuts, with a column per level.
export default function LevelCutsCard({ grid, selection }: LevelCutsCardProps) {
  const { set, ageGroup, course, sex } = selection;
  const title = `${sex === "female" ? "Girls" : "Boys"} ${ageGroup.label}, ${courseShort(course)}`;
  const cutsGrid = levelsCutsGrid(grid);
  const sharedCuts =
    ageGroup.standard.label === ageGroup.label
      ? ""
      : ` ${cutSetPublisher(set.name)} uses its ${ageGroup.standard.label} cuts for this age group.`;

  return (
    <section className="rounded-card border border-border bg-surface-raised p-4 tablet:px-6 tablet:py-7">
      <div className="mb-5 tablet:mb-3 tablet:px-2">
        <h2 className="text-2xl text-heading tablet:text-3xl">{title}</h2>
        <p className="mt-1.5 max-w-prose text-sm text-text-secondary">
          Every cut time for this group, slowest to fastest.{sharedCuts}
        </p>
      </div>
      {cutsGrid.rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-text-secondary">
          {set.name} has no cuts for this group. Try another course or age
          group.
        </p>
      ) : (
        <>
          <CutsTable grid={cutsGrid} caption={`${title} cut times`} />
          <CutsTiles grid={cutsGrid} />
        </>
      )}
      <div className="mt-3 tablet:px-2">
        <ReadOnlyCutsNote />
      </div>
    </section>
  );
}
