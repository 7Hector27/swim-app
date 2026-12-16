"use client";

import { useMemo, useState, useTransition } from "react";
import type { LessonLocation, PoolClosure } from "@swim-app/shared";

import { setDefaultPoolAction } from "./actions";
import { formatDateRangeLA } from "./availabilityFormat";

interface Props {
  initialLocations: LessonLocation[];
  closures: PoolClosure[];
  todayIso: string;
  onAddClosure: (locationId: string) => void;
  onEditClosure: (closure: PoolClosure) => void;
  onDeleteClosure: (closure: PoolClosure) => void;
}

export default function PoolsCard({
  initialLocations,
  closures,
  todayIso,
  onAddClosure,
  onEditClosure,
  onDeleteClosure,
}: Props) {
  const [locations, setLocations] = useState(initialLocations);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const defaultId = locations.find((loc) => loc.isDefault)?.id ?? null;

  // Only upcoming closures per pool — past ones are hidden to keep the list
  // focused on what still needs follow-up. "Upcoming" means end_date >= today
  // (an ongoing closure counts as upcoming until its last covered day).
  const closuresByPool = useMemo(() => {
    const map = new Map<string, PoolClosure[]>();
    for (const closure of closures) {
      if (closure.endDate < todayIso) continue;
      const list = map.get(closure.locationId) ?? [];
      list.push(closure);
      map.set(closure.locationId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startDate.localeCompare(b.startDate));
    }
    return map;
  }, [closures, todayIso]);

  function handleSelect(id: string) {
    if (id === defaultId || pending) return;
    setError(null);
    const previous = locations;
    setLocations((prev) =>
      prev.map((loc) => ({ ...loc, isDefault: loc.id === id })),
    );
    startTransition(async () => {
      const result = await setDefaultPoolAction(id);
      if (!result.ok) {
        setLocations(previous);
        setError("Couldn't update the default pool. Try again.");
      }
    });
  }

  if (locations.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="pools-heading"
      className="rounded-card border border-border bg-background p-5 flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <h2
          id="pools-heading"
          className="text-base font-heading font-semibold text-heading"
          style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
        >
          Pools
        </h2>
        <p className="text-sm text-text-secondary">
          Your default pool is preselected when parents and you start a new
          booking. Add a closure to block bookings at a pool for a date range.
        </p>
      </div>

      <ul className="flex flex-col divide-y divide-border">
        {locations.map((location) => {
          const active = location.id === defaultId;
          const poolClosures = closuresByPool.get(location.id) ?? [];
          return (
            <li key={location.id} className="py-3 flex flex-col gap-3">
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  type="button"
                  onClick={() => handleSelect(location.id)}
                  aria-pressed={active}
                  disabled={pending}
                  className="min-h-[44px] flex items-center gap-3 text-left transition-colors duration-150 motion-reduce:transition-none disabled:opacity-60 disabled:cursor-default"
                >
                  <span
                    aria-hidden="true"
                    className={[
                      "w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0",
                      active ? "border-accent" : "border-border",
                    ].join(" ")}
                  >
                    <span
                      className={[
                        "block w-2.5 h-2.5 rounded-full transition-transform duration-150 motion-reduce:transition-none",
                        active ? "bg-accent scale-100" : "scale-0",
                      ].join(" ")}
                    />
                  </span>
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-semibold text-text truncate">
                      {location.name}
                    </span>
                    {active && (
                      <span className="text-[10px] font-bold uppercase tracking-wider text-accent shrink-0">
                        Default
                      </span>
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddClosure(location.id)}
                  className="ml-auto inline-flex items-center justify-center h-9 px-3 rounded-button border border-border text-text-secondary text-xs font-semibold transition-colors duration-150 hover:border-text-secondary hover:text-text"
                >
                  + Add closure
                </button>
              </div>

              {poolClosures.length > 0 && (
                <ul className="flex flex-col gap-2 pl-8">
                  {poolClosures.map((closure) => (
                    <li
                      key={closure.id}
                      className="rounded-card border border-border bg-surface-soft p-3 flex items-start gap-3"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-text">
                          {formatDateRangeLA(closure.startDate, closure.endDate)}
                        </p>
                        {closure.note !== null && closure.note.length > 0 && (
                          <p className="text-xs text-text-secondary mt-0.5">
                            {closure.note}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onEditClosure(closure)}
                          className="text-xs font-semibold text-link hover:text-link-hover transition-colors duration-150"
                        >
                          Edit
                        </button>
                        <span aria-hidden="true" className="text-text-secondary">
                          ·
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteClosure(closure)}
                          className="text-xs font-semibold text-danger hover:opacity-80 transition-opacity duration-150"
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      {error !== null && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
