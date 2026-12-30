import type { MeetSwimResponse, PersonalBest } from "@swim-app/shared";

import SwimTag from "@/components/SwimTag";
import { courseShort, eventName, swimTime } from "@/lib/swimLabels";
import { CARD } from "../cardStyles";
import { formatDayMonth } from "../helpers";
import SwimActions from "./SwimActions";

interface SwimListProps {
  swimmerId: string;
  swims: MeetSwimResponse[];
  personalBests: PersonalBest[];
}

// Plain list for when the standards view didn't load.
export default function SwimList({ swimmerId, swims, personalBests }: SwimListProps) {
  const bestSwimIds = new Set(personalBests.map((best) => best.swimId));
  return (
    <section aria-label="Recorded swims" className={CARD}>
      <ul>
        {swims.map((swim) => (
          <li
            key={swim.id}
            className="flex flex-wrap items-center gap-x-3 border-t border-border py-2 text-sm first:border-t-0"
          >
            <span className="font-bold text-heading">
              {eventName(swim)} {courseShort(swim.course)}
            </span>
            <span className="text-text-secondary">
              {formatDayMonth(swim.swumOn)}
              {swim.meetName && ` · ${swim.meetName}`}
            </span>
            {swim.swimType === "practice" && (
              <span className="text-xs text-text-secondary">Practice</span>
            )}
            {bestSwimIds.has(swim.id) && swim.swimType !== "practice" && (
              <SwimTag tone="pb">PB</SwimTag>
            )}
            {swim.isDq && <SwimTag tone="dq">DQ</SwimTag>}
            <b className="ml-auto text-heading tabular-nums">{swimTime(swim)}</b>
            <SwimActions swim={swim} swimmerId={swimmerId} />
          </li>
        ))}
      </ul>
    </section>
  );
}
