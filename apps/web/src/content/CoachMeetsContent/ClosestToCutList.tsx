import { formatSwimTime } from "@swim-app/shared";

import { courseShort, eventName, toCutLabel } from "@/lib/swimLabels";

import CutTrack from "./CutTrack";
import SwimmerTimesLink from "./SwimmerTimesLink";
import type { ClosestRow } from "./timesHelpers";
import { CELL, HEAD_CELL, ROW, SUB_LINE, SWIMMER_CELL, TABLE } from "./timesTableStyles";

interface ClosestToCutListProps {
  rows: readonly ClosestRow[];
  shown: { desktop: number; phone: number };
}

function rowKey(row: ClosestRow): string {
  return [row.swimmerId, row.eventDistance, row.eventStroke, row.course].join(
    "|",
  );
}

export default function ClosestToCutList({
  rows,
  shown,
}: ClosestToCutListProps) {
  return (
    <>
      <table className={TABLE}>
        <caption className="sr-only">Closest to a cut</caption>
        <thead>
          <tr>
            {["Swimmer", "Event", "Best", "Progress to next cut", "Gap"].map(
              (heading) => (
                <th key={heading} scope="col" className={HEAD_CELL}>
                  {heading}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, shown.desktop).map((row) => (
            <tr key={rowKey(row)} className={ROW}>
              <th scope="row" className={`${CELL} ${SWIMMER_CELL}`}>
                <SwimmerTimesLink swimmer={row} />
                <span className={SUB_LINE}>{row.ageGroup.label}</span>
              </th>
              <td className={CELL}>
                {eventName(row)}
                <span className={SUB_LINE}>{courseShort(row.course)}</span>
              </td>
              <td className={CELL}>
                <span className="font-bold tabular-nums">
                  {formatSwimTime(row.timeHundredths)}
                </span>
                <span className={SUB_LINE}>{row.meetName}</span>
              </td>
              <td className={`${CELL} w-1/3`}>
                <CutTrack cutName={row.cutName} nextCut={row.nextCut} />
              </td>
              <td
                className={`${CELL} font-bold whitespace-nowrap tabular-nums`}
              >
                {toCutLabel(row.nextCut.secondsAway, row.nextCut.name)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="divide-y divide-border border-b border-border tablet:hidden">
        {rows.slice(0, shown.phone).map((row) => (
          <li key={rowKey(row)} className={`${ROW} relative flex flex-col gap-2 py-4`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <SwimmerTimesLink swimmer={row} />
                <span className={SUB_LINE}>{row.ageGroup.label}</span>
              </div>
              <span className="flex-none text-sm font-bold text-text tabular-nums">
                {toCutLabel(row.nextCut.secondsAway, row.nextCut.name)}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm text-text">
              <div>
                <dt className="text-xs font-bold text-text-secondary">Event</dt>
                <dd>
                  {eventName(row)}, {courseShort(row.course)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-bold text-text-secondary">Best</dt>
                <dd>
                  <span className="font-bold tabular-nums">
                    {formatSwimTime(row.timeHundredths)}
                  </span>{" "}
                  {row.meetName}
                </dd>
              </div>
            </dl>
            <CutTrack cutName={row.cutName} nextCut={row.nextCut} />
          </li>
        ))}
      </ul>
    </>
  );
}
