import { useState } from "react";
import type { PersonalBest } from "@swim-app/shared";

import TimeInput from "@/components/TimeInput";
import { eventName } from "@/lib/swimLabels";

import { isRowChanged, type EventRow } from "./eventRows";
import EventSelect from "./EventSelect";
import { eventTags, type EventTag, type SwimmerCutContext } from "./eventTags";

interface EventRowEditorProps {
  row: EventRow;
  takenKeys: ReadonlySet<string>;
  bestBefore: PersonalBest | null;
  context: SwimmerCutContext;
  onEdit: (changes: Partial<EventRow>) => void;
  onRemove: () => void;
}

const TAG_TONES: Record<EventTag["tone"], string> = {
  pb: "bg-pill-countdown-background text-pill-countdown-text",
  cut: "bg-cut-background text-cut-text",
  neutral: "bg-surface-soft text-text",
  dq: "bg-danger/12 text-danger",
};

function hintFor(row: EventRow, bestBefore: PersonalBest | null): string {
  if (row.event === null) return "Pick an event to save this swim.";
  if (bestBefore === null)
    return "No time yet in this event. Type a time or mark DQ.";
  return `PB ${bestBefore.timeString}. Type a time or mark DQ.`;
}

export default function EventRowEditor({
  row,
  takenKeys,
  bestBefore,
  context,
  onEdit,
  onRemove,
}: EventRowEditorProps) {
  const [isConfirmingRemove, setIsConfirmingRemove] = useState(false);
  const rowName = row.event === null ? "this row" : eventName(row.event);
  const tags = eventTags(row, bestBefore, context);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-2.5 tablet:flex-row tablet:items-center">
        <EventSelect
          course={context.course}
          value={row.event}
          takenKeys={takenKeys}
          onChange={(event) => onEdit({ event })}
        />
        {/* Never wraps: time, DQ and remove stay on one line on every phone. */}
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <TimeInput
            size="bare"
            label={`Time for ${rowName}`}
            value={row.timeHundredths}
            onChange={(timeHundredths) => onEdit({ timeHundredths })}
          />
          <button
            type="button"
            aria-pressed={row.isDq}
            aria-label={`DQ ${rowName}`}
            onClick={() => onEdit({ isDq: !row.isDq })}
            className={`h-12 w-12 flex-none rounded-xl border text-sm font-bold transition-transform duration-150 active:scale-[0.97] ${
              row.isDq
                ? "border-danger bg-danger/12 text-danger"
                : "border-border bg-surface-raised text-text-secondary"
            }`}
          >
            DQ
          </button>
          <button
            type="button"
            aria-label={`Remove ${rowName}`}
            onClick={() =>
              row.saved === null ? onRemove() : setIsConfirmingRemove(true)
            }
            className="ml-auto flex h-11 w-11 flex-none items-center justify-center rounded-full text-text-secondary transition-colors duration-150 hover:bg-surface-soft hover:text-text"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M2 2l8 8M10 2l-8 8"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </div>

      {isConfirmingRemove && (
        <div
          role="group"
          aria-label="Confirm remove"
          className="flex flex-wrap items-center gap-2"
        >
          <p className="text-sm text-text">Remove this saved swim?</p>
          <button
            type="button"
            onClick={onRemove}
            className="min-h-11 rounded-button bg-danger px-4 text-sm font-bold text-button-danger-text"
          >
            Remove
          </button>
          <button
            type="button"
            onClick={() => setIsConfirmingRemove(false)}
            className="min-h-11 rounded-button border border-border px-4 text-sm font-bold text-text"
          >
            Keep
          </button>
        </div>
      )}

      {tags.length === 0 ? (
        <p className="text-sm text-text-secondary">
          {hintFor(row, bestBefore)}
        </p>
      ) : (
        <ul aria-live="polite" className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <li
              key={tag.label}
              className={`${TAG_TONES[tag.tone]} rounded-full px-2.5 py-1 text-xs font-bold`}
            >
              {tag.label}
            </li>
          ))}
          {row.saved !== null && isRowChanged(row) && (
            <li className="px-1 py-1 text-xs font-bold text-text-secondary">
              Unsaved
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
