"use client";

import { useId, useState } from "react";
import type { LessonDurationMinutes, LessonLocation } from "@swim-app/shared";

import ChoiceGroup from "@/content/CoachBookLessonContent/ChoiceGroup";

interface Props {
  locations: LessonLocation[];
  locationId: string | null;
  poolName: string;
  closedPoolIds: ReadonlySet<string>;
  durationMinutes: LessonDurationMinutes;
  onPoolChange: (locationId: string) => void;
  onLengthChange: (durationMinutes: LessonDurationMinutes) => void;
}

const LENGTHS: LessonDurationMinutes[] = [30, 45, 60];
const LABEL = "text-xs font-bold uppercase tracking-[0.08em] text-text-secondary";

// The pool and length in use, with a Change link that opens the chips.
export default function PoolAndLength({
  locations,
  locationId,
  poolName,
  closedPoolIds,
  durationMinutes,
  onPoolChange,
  onLengthChange,
}: Props) {
  const panelId = useId();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="rounded-[14px] bg-card-inset-bg px-3.5 py-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className={LABEL}>Pool and length</p>
          <p className="text-base font-bold text-heading">
            {poolName} · {durationMinutes} min
          </p>
        </div>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={panelId}
          aria-label={isOpen ? "Close pool and length" : "Change pool and length"}
          onClick={() => setIsOpen((open) => !open)}
          className="min-h-11 min-w-11 flex-none text-sm font-bold text-link transition-colors duration-150 hover:text-link-hover"
        >
          {isOpen ? "Close" : "Change"}
        </button>
      </div>
      <div id={panelId} hidden={!isOpen} className="pb-2 pt-3">
        <p className={`mb-2 ${LABEL}`}>Pool</p>
        <ChoiceGroup
          label="Pool"
          look="chips"
          choices={locations.map((location) => ({
            value: location.id,
            label: closedPoolIds.has(location.id) ? `${location.name} (closed)` : location.name,
            isDisabled: closedPoolIds.has(location.id) && location.id !== locationId,
          }))}
          value={locationId}
          onChange={onPoolChange}
        />
        <p className={`mb-2 mt-4 ${LABEL}`}>Length</p>
        <ChoiceGroup
          label="Length"
          look="chips"
          choices={LENGTHS.map((length) => ({ value: String(length), label: `${length} min` }))}
          value={String(durationMinutes)}
          onChange={(value) => {
            const length = LENGTHS.find((candidate) => String(candidate) === value);
            if (length !== undefined) onLengthChange(length);
          }}
        />
      </div>
    </div>
  );
}
