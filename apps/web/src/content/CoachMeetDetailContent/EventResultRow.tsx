import type { ReactNode } from "react";
import type { MeetResultEventRow } from "@swim-app/shared";

import StatChip from "@/components/StatChip";
import { eventName, swimTime } from "@/lib/swimLabels";

import { comparisonLabel, toCutLabel } from "./helpers";

interface EventResultRowProps {
  event: MeetResultEventRow;
}

interface LabeledValueProps {
  label: string;
  className?: string;
  children: ReactNode;
}

export const EVENT_COLUMNS_CLASS =
  "tablet:grid-cols-[6.5rem_5rem_minmax(0,1.6fr)_minmax(0,1fr)_9rem] tablet:gap-x-3";

// The label sits above the value on phones. On larger screens the column
// heading covers it, and it stays for screen readers.
function LabeledValue({ label, className = "", children }: LabeledValueProps) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="mb-1 text-xs font-bold text-text-secondary tablet:sr-only">
        {label}
      </dt>
      <dd className="text-sm text-text-secondary">{children}</dd>
    </div>
  );
}

function CutValue({ event }: EventResultRowProps) {
  if (event.cutName === null) return "No cut";
  if (event.isNewCut) {
    return <StatChip tone="cut">New {event.cutName} cut</StatChip>;
  }
  return <StatChip tone="neutral">{event.cutName}</StatChip>;
}

export default function EventResultRow({ event }: EventResultRowProps) {
  const comparison = comparisonLabel(event);

  return (
    <li
      className={`${EVENT_COLUMNS_CLASS} grid grid-cols-[1fr_auto] gap-y-1.5 py-3 tablet:min-h-16 tablet:items-center`}
    >
      <p className="font-bold text-text">{eventName(event)}</p>
      <p
        className={`text-right font-heading text-lg font-semibold tabular-nums tablet:text-left ${event.isDq ? "text-danger" : "text-heading"}`}
      >
        {event.isDq ? "DQ" : swimTime(event)}
      </p>
      <dl className="col-span-2 grid grid-cols-[minmax(max-content,1.25fr)_minmax(max-content,1fr)_minmax(0,1fr)] items-start gap-x-2 tablet:contents">
        <LabeledValue label="Vs. best">
          {comparison.tone === null ? (
            <span className="font-bold">{comparison.label}</span>
          ) : (
            <StatChip tone={comparison.tone}>{comparison.label}</StatChip>
          )}
        </LabeledValue>
        {/* A DQ earns no cut and has no next one. */}
        {!event.isDq && (
          <>
            <LabeledValue
              label="Cut"
              className="tablet:order-1 tablet:text-right"
            >
              <CutValue event={event} />
            </LabeledValue>
            <LabeledValue label="Next cut">
              {event.nextCutName !== null &&
              event.nextCutSecondsAway !== null ? (
                toCutLabel(event.nextCutSecondsAway, event.nextCutName)
              ) : (
                <span className="tablet:sr-only">None</span>
              )}
            </LabeledValue>
          </>
        )}
      </dl>
    </li>
  );
}
