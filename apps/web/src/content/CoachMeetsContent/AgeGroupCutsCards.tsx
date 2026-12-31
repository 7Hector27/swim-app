import type { Sex, StandardsByAgeGroupResponse } from "@swim-app/shared";

import { courseShort } from "@/lib/swimLabels";

import { ageGroupCutsGrid } from "./cutsHelpers";
import CutsTable from "./CutsTable";
import CutsTiles from "./CutsTiles";
import ReadOnlyCutsNote from "./ReadOnlyCutsNote";

interface AgeGroupCutsCardsProps {
  cuts: StandardsByAgeGroupResponse;
  // The one shown on phones. Wider screens show both.
  phoneSex: Sex;
}

const TABLES: { sex: Sex; title: string }[] = [
  { sex: "female", title: "Girls" },
  { sex: "male", title: "Boys" },
];

// A set with one qualifying time per event: every age group is a column.
export default function AgeGroupCutsCards({
  cuts,
  phoneSex,
}: AgeGroupCutsCardsProps) {
  const course = courseShort(cuts.course);

  return (
    <div className="flex flex-col gap-4">
      {TABLES.map(({ sex, title }) => {
        const grid = ageGroupCutsGrid(cuts, sex);
        return (
          <section
            key={sex}
            aria-label={title}
            className={`${sex === phoneSex ? "" : "hidden tablet:block"} rounded-card border border-border bg-surface-raised p-4 tablet:px-6 tablet:py-5`}
          >
            <div className="mb-4 tablet:mb-2 tablet:flex tablet:items-baseline tablet:justify-between tablet:gap-4 tablet:px-2">
              <h2 className="text-2xl text-heading">
                {title}
                <span className="tablet:hidden">, {course}</span>
              </h2>
              <p className="mt-1 text-sm text-text-secondary tablet:mt-0">
                <span className="tablet:hidden">
                  One qualifying time per age group.
                </span>
                <span className="hidden tablet:inline">
                  {course}, one qualifying time per age group
                </span>
              </p>
            </div>
            {grid.rows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-4 text-sm text-text-secondary">
                No cuts for {title.toLowerCase()} in this course.
              </p>
            ) : (
              <>
                <CutsTable
                  grid={grid}
                  caption={`${title}, ${course} qualifying times`}
                />
                <CutsTiles grid={grid} />
              </>
            )}
          </section>
        );
      })}
      <ReadOnlyCutsNote />
    </div>
  );
}
