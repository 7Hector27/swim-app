import { formatSwimTime, type TimesBoardBest } from "@swim-app/shared";

import StatChip from "@/components/StatChip";
import { shortDateLabel } from "@/lib/meetLabels";
import { toCutLabel } from "@/lib/swimLabels";

import SwimmerTimesLink from "./SwimmerTimesLink";
import type { RankedBest } from "./timesHelpers";
import { CELL, HEAD_CELL, ROW, SUB_LINE, SWIMMER_CELL, TABLE } from "./timesTableStyles";

interface BestTimesListProps {
  rows: readonly RankedBest[];
  shown: { desktop: number; phone: number };
  todayIso: string;
}

function nextCutLabel(best: TimesBoardBest): string {
  if (best.nextCut !== null) {
    return toCutLabel(best.nextCut.secondsAway, best.nextCut.name);
  }
  return best.cutName === null ? "No cuts for this event" : "Top cut";
}

function CutChip({ cutName }: { cutName: string | null }) {
  if (cutName === null) {
    return <span className="text-xs text-text-secondary">No cut</span>;
  }
  return <StatChip tone="cut">{cutName}</StatChip>;
}

export default function BestTimesList({
  rows,
  shown,
  todayIso,
}: BestTimesListProps) {
  return (
    <>
      <table className={TABLE}>
        <caption className="sr-only">Best times</caption>
        <thead>
          <tr>
            {[
              "Rank",
              "Swimmer",
              "Age",
              "Best time",
              "Cut",
              "Swum at",
              "Next cut",
            ].map((heading) => (
              <th key={heading} scope="col" className={HEAD_CELL}>
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, shown.desktop).map((row) => (
            <tr key={row.swimmerId} className={ROW}>
              <td className={`${CELL} font-heading text-base`}>{row.rank}</td>
              <th scope="row" className={`${CELL} ${SWIMMER_CELL}`}>
                <SwimmerTimesLink swimmer={row} />
              </th>
              <td className={CELL}>{row.age}</td>
              <td
                className={`${CELL} font-heading text-lg font-semibold tabular-nums`}
              >
                {formatSwimTime(row.timeHundredths)}
              </td>
              <td className={CELL}>
                <CutChip cutName={row.cutName} />
              </td>
              <td className={CELL}>
                {row.meetName}
                <span className={SUB_LINE}>
                  {shortDateLabel(row.swumOn, todayIso)}
                </span>
              </td>
              <td className={`${CELL} font-bold tabular-nums`}>
                {nextCutLabel(row)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="divide-y divide-border border-b border-border tablet:hidden">
        {rows.slice(0, shown.phone).map((row) => (
          <li key={row.swimmerId} className={`${ROW} relative flex items-center gap-3 py-3`}>
            <span className="w-6 flex-none font-heading text-base text-text">
              <span className="sr-only">Rank </span>
              {row.rank}
            </span>
            <div className="min-w-0 flex-1">
              <SwimmerTimesLink swimmer={row} />
              <span className={SUB_LINE}>
                {[
                  `Age ${row.age}`,
                  ...(row.meetName === null ? [] : [row.meetName]),
                  shortDateLabel(row.swumOn, todayIso),
                ].join(", ")}
              </span>
              <span className={SUB_LINE}>Next: {nextCutLabel(row)}</span>
            </div>
            <div className="flex flex-none flex-col items-end gap-1">
              <span className="font-heading text-lg font-semibold text-text tabular-nums">
                {formatSwimTime(row.timeHundredths)}
              </span>
              <CutChip cutName={row.cutName} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
