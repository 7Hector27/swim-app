import type { ReactNode } from "react";
import {
  DISTANCES_BY_COURSE,
  type CoachSwimmer,
  type PersonalBest,
} from "@swim-app/shared";

import { eventKeyOf, eventName } from "@/lib/swimLabels";

import {
  newRow,
  removeRow,
  type SwimEvent,
  type SwimmerDraft,
} from "./eventRows";
import EventRowEditor from "./EventRowEditor";
import type { SwimmerCutContext } from "./eventTags";

interface SwimmerPanelProps {
  swimmer: CoachSwimmer;
  // "Girls 9-10", or null for adults.
  groupLabel: string | null;
  // "3 of 6"
  position: string;
  draft: SwimmerDraft;
  context: SwimmerCutContext;
  // The swimmer's best before this meet, by event.
  bestsByEvent: ReadonlyMap<string, PersonalBest>;
  lastMeetEvents: SwimEvent[];
  onChange: (draft: SwimmerDraft) => void;
  footer: ReactNode;
}

function PlusIcon() {
  return (
    <svg
      width="10"
      height="10"
      viewBox="0 0 10 10"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5 1v8M1 5h8"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

export default function SwimmerPanel({
  swimmer,
  groupLabel,
  position,
  draft,
  context,
  bestsByEvent,
  lastMeetEvents,
  onChange,
  footer,
}: SwimmerPanelProps) {
  const usedKeys = draft.rows.flatMap((row) =>
    row.event === null ? [] : [eventKeyOf(row.event)],
  );
  const quickEvents = lastMeetEvents.filter(
    (event) =>
      DISTANCES_BY_COURSE[context.course][event.eventStroke].includes(
        event.eventDistance,
      ) && !usedKeys.includes(eventKeyOf(event)),
  );

  function addRow(event: SwimEvent | null): void {
    onChange({ ...draft, rows: [...draft.rows, newRow(event)] });
  }

  return (
    <section className="rounded-card border border-border bg-surface-raised p-4 tablet:p-7">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[1.625rem] break-words text-heading">
            {swimmer.firstName} {swimmer.lastName}
          </h2>
          <p className="mt-0.5 text-sm text-text-secondary">
            {groupLabel !== null && `${groupLabel}. `}Cuts update as you type.
          </p>
        </div>
        <p className="mt-1.5 flex-none text-sm font-bold text-text-secondary">
          {position}
        </p>
      </header>

      <ul className="mt-2 divide-y divide-border border-b border-border">
        {draft.rows.map((row) => {
          const ownKey = row.event === null ? null : eventKeyOf(row.event);
          return (
            <li key={row.clientId} className="py-3.5">
              <EventRowEditor
                row={row}
                takenKeys={new Set(usedKeys.filter((key) => key !== ownKey))}
                bestBefore={
                  ownKey === null
                    ? null
                    : (bestsByEvent.get(`${ownKey}|${context.course}`) ?? null)
                }
                context={context}
                onEdit={(changes) =>
                  onChange({
                    ...draft,
                    rows: draft.rows.map((candidate) =>
                      candidate === row ? { ...row, ...changes } : candidate,
                    ),
                  })
                }
                onRemove={() => onChange(removeRow(draft, row.clientId))}
              />
            </li>
          );
        })}
        {draft.rows.length === 0 && (
          <li className="py-5 text-sm text-text-secondary">
            No events yet. Add one below.
          </li>
        )}
      </ul>

      <div className="mt-4">
        {quickEvents.length > 0 && (
          <p className="mb-2 text-xs font-bold text-text-secondary">
            Swam last time
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {quickEvents.map((event) => (
            <button
              key={eventKeyOf(event)}
              type="button"
              aria-label={`Add ${eventName(event)}`}
              onClick={() => addRow(event)}
              className="inline-flex h-11 items-center gap-2 rounded-full border border-dashed border-placeholder-border px-4 text-sm font-bold text-text transition-transform duration-150 active:scale-[0.97]"
            >
              <PlusIcon />
              {eventName(event)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => addRow(null)}
            className="inline-flex h-11 items-center gap-2 px-3 text-sm font-bold text-link"
          >
            <PlusIcon />
            {quickEvents.length > 0 ? "Other event" : "Add event"}
          </button>
        </div>
      </div>

      {footer}
    </section>
  );
}
