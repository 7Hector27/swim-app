import type { StandardsAdminGridResponse } from "@swim-app/shared";

interface CutsTilesProps {
  grid: StandardsAdminGridResponse;
}

// The phone version of the cuts table: one block of tiles per event.
export default function CutsTiles({ grid }: CutsTilesProps) {
  const fastest = grid.levels.at(-1);

  return (
    <div className="divide-y divide-border tablet:hidden">
      {grid.rows.map((row) => (
        <section key={row.eventLabel} className="py-4 first:pt-0">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <h3 className="text-lg text-heading">{row.eventLabel}</h3>
            <span className="text-xs text-text-secondary">
              {grid.course === "scy" ? "Yards" : "Meters"}
            </span>
          </div>
          <dl className="grid grid-cols-3 gap-2">
            {grid.levels.map((level) => (
              <div
                key={level.id}
                className={`rounded-xl px-3 py-2 ${
                  level.id === fastest?.id
                    ? "bg-cut-background text-cut-text"
                    : "bg-surface-soft text-text"
                }`}
              >
                <dt className="text-xs font-bold">{level.name}</dt>
                <dd className="font-bold tabular-nums">
                  {row.cellsByLevelId[level.id]?.cutTimeString ?? "No cut"}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
