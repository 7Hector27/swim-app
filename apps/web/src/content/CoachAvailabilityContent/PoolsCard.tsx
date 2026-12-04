"use client";

import { useState, useTransition } from "react";
import type { LessonLocation } from "@swim-app/shared";

import { setDefaultPoolAction } from "./actions";

interface Props {
  initialLocations: LessonLocation[];
}

export default function PoolsCard({ initialLocations }: Props) {
  const [locations, setLocations] = useState(initialLocations);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const defaultId = locations.find((loc) => loc.isDefault)?.id ?? null;

  function handleSelect(id: string) {
    if (id === defaultId || pending) return;
    setError(null);
    // Optimistic: flip is_default locally so the radio moves immediately.
    // On failure, revert and surface a message.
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
          booking. Only one pool can be the default.
        </p>
      </div>

      <ul className="flex flex-col divide-y divide-border">
        {locations.map((location) => {
          const active = location.id === defaultId;
          return (
            <li key={location.id}>
              <button
                type="button"
                onClick={() => handleSelect(location.id)}
                aria-pressed={active}
                disabled={pending}
                className="w-full min-h-[48px] py-3 flex items-center gap-3 text-left transition-colors duration-150 motion-reduce:transition-none hover:bg-surface-soft disabled:opacity-60 disabled:cursor-default"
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
                <span className="flex-1 min-w-0 flex items-center gap-2">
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
