import { useState } from "react";
import Link from "next/link";
import type { MeetSwimResponse, TimesViewEventCard } from "@swim-app/shared";

import SwimTag from "@/components/SwimTag";
import { eventName, swimTime } from "@/lib/swimLabels";
import { CARD, TEXT_LINK } from "../cardStyles";
import { formatDayMonth } from "../helpers";
import SwimmerIcon from "../SwimmerIcon";
import SwimActions from "./SwimActions";

interface MeetHistoryProps {
  swimmerId: string;
  event: TimesViewEventCard;
  // The full records, needed to edit or delete.
  swims: MeetSwimResponse[];
}

const ROWS_SHOWN = 5;

export default function MeetHistory({ swimmerId, event, swims }: MeetHistoryProps) {
  const [showsAll, setShowsAll] = useState(false);
  const [openSwimId, setOpenSwimId] = useState<string | null>(null);
  const rows = showsAll ? event.history : event.history.slice(0, ROWS_SHOWN);

  return (
    <section aria-labelledby="times-history-heading" className={`${CARD} min-w-0`}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 id="times-history-heading" className="text-lg text-heading">
          Meet history
        </h2>
        <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-bold text-accent">
          {eventName(event)}
        </span>
      </div>
      <ul>
        {rows.map((row) => {
          const isOpen = row.swimId === openSwimId;
          const swim = swims.find((entry) => entry.id === row.swimId);
          return (
            <li key={row.swimId} className="border-t border-border first:border-t-0">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpenSwimId(isOpen ? null : row.swimId)}
                className="flex min-h-12 w-full items-center gap-3 py-2 text-left text-sm"
              >
                <span className="w-12 flex-none text-text-secondary">
                  {formatDayMonth(row.swumOn)}
                </span>
                <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="min-w-0 font-bold break-words text-heading">
                    {row.meetName ?? "Unknown meet"}
                  </span>
                  <span className="flex items-center gap-1.5">
                    {row.isPb && <SwimTag tone="pb">PB</SwimTag>}
                    {row.newCutLabel !== null && (
                      <SwimTag tone="cut">New {row.newCutLabel}</SwimTag>
                    )}
                    {row.isDq && (
                      <>
                        <span className="text-xs text-text-secondary">not counted</span>
                        <SwimTag tone="dq">DQ</SwimTag>
                      </>
                    )}
                  </span>
                </span>
                {swimTime(row) !== null && (
                  <b
                    className={`flex-none tabular-nums ${row.isDq ? "text-text-secondary" : "text-heading"}`}
                  >
                    {swimTime(row)}
                  </b>
                )}
                <SwimmerIcon name={isOpen ? "chevronDown" : "chevronRight"} size={14} />
              </button>
              {isOpen && (
                <div className="mb-2 flex flex-wrap items-center gap-x-5 rounded-xl bg-surface-soft px-4 py-1">
                  {row.meetId !== null && (
                    <Link href={`/coach/meets/${row.meetId}`} className={TEXT_LINK}>
                      Open meet
                    </Link>
                  )}
                  {swim && <SwimActions swim={swim} swimmerId={swimmerId} />}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {event.history.length > ROWS_SHOWN && (
        <button
          type="button"
          onClick={() => setShowsAll((current) => !current)}
          className={TEXT_LINK}
        >
          {showsAll ? "Show fewer" : `View all ${event.history.length} swims`}
        </button>
      )}
    </section>
  );
}
