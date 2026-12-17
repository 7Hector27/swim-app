"use client";

import { useMemo, useState } from "react";
import type { CoachSwimmer } from "@swim-app/shared";

interface Props {
  sourceId: string;
  sourceFirstName: string;
  candidates: CoachSwimmer[];
}

// Server-filtered to exclude unlinked swimmers (householdName === null)
// and archived rows. The client-side filter is a simple case-insensitive
// substring match on firstName / lastName / householdName.
export default function MergeDestinationPicker({
  sourceId,
  sourceFirstName,
  candidates,
}: Props) {
  const [query, setQuery] = useState("");
  const trimmed = query.trim().toLowerCase();

  const results = useMemo(() => {
    if (trimmed.length === 0) return candidates.slice(0, 50);
    return candidates
      .filter((swimmer) => {
        const parts = [
          swimmer.firstName,
          swimmer.lastName,
          swimmer.householdName ?? "",
          ...swimmer.memberNames,
        ]
          .join(" ")
          .toLowerCase();
        return parts.includes(trimmed);
      })
      .slice(0, 50);
  }, [candidates, trimmed]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <a
          href={`/coach/swimmers/${sourceId}`}
          className="text-sm text-link underline hover:text-link-hover"
        >
          <span aria-hidden>←</span> Back to {sourceFirstName}
        </a>
      </div>

      <div>
        <h1 className="text-heading">Merge into a family&apos;s swimmer</h1>
        <p className="text-sm text-text-secondary mt-1">
          Pick the family profile this unlinked swimmer is actually the
          same kid as. The next step shows a side-by-side preview before
          anything moves.
        </p>
      </div>

      <label className="flex flex-col gap-1 text-sm text-text">
        <span className="font-semibold">Find a family swimmer</span>
        <input
          type="search"
          inputMode="search"
          autoComplete="off"
          placeholder="Search by name or parent"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-11 px-3 rounded-button border border-border bg-background text-text text-base focus:outline focus:outline-2 focus:outline-focus-ring"
        />
      </label>

      {results.length === 0 ? (
        <p className="text-sm text-text-secondary">
          No family swimmers match that search.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {results.map((swimmer) => (
            <li key={swimmer.id}>
              <a
                href={`/coach/swimmers/${sourceId}/merge?destinationId=${swimmer.id}`}
                className="block rounded-card border border-border bg-background hover:bg-surface-soft p-3 transition-colors"
              >
                <p className="font-semibold text-text text-sm">
                  {swimmer.firstName} {swimmer.lastName}
                </p>
                <p className="text-xs text-text-secondary mt-0.5">
                  Age {swimmer.age}
                  {swimmer.householdName ? ` · ${swimmer.householdName}` : ""}
                </p>
                {swimmer.memberNames.length > 0 && (
                  <p className="text-xs text-text-secondary mt-0.5">
                    {swimmer.memberNames.join(", ")}
                  </p>
                )}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
