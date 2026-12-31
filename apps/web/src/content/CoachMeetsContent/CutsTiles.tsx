import type { CutsGrid } from "./cutsHelpers";

interface CutsTilesProps {
  grid: CutsGrid;
}

// The phone version of the cuts table: one block of tiles per event.
export default function CutsTiles({ grid }: CutsTilesProps) {
  return (
    <div className="divide-y divide-border tablet:hidden">
      {grid.rows.map((row) => (
        <section key={row.label} className="py-4 first:pt-0">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <h3 className="text-lg text-heading">{row.label}</h3>
            <span className="text-xs text-text-secondary">{row.note}</span>
          </div>
          <dl className="grid grid-cols-3 gap-2">
            {grid.columns
              .filter((column) => row.timeByColumnId[column.id] !== undefined)
              .map((column) => (
                <div
                  key={column.id}
                  className={`rounded-xl px-3 py-2 ${
                    column.isFastest
                      ? "bg-cut-background text-cut-text"
                      : "bg-surface-soft text-text"
                  }`}
                >
                  <dt className="text-xs font-bold">{column.label}</dt>
                  <dd className="font-bold tabular-nums">
                    {row.timeByColumnId[column.id]}
                  </dd>
                </div>
              ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
