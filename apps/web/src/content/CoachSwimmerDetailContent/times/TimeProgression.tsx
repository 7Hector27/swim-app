import { useState } from "react";
import { formatSwimTime, type TimesViewCourseBlock, type TimesViewEventCard } from "@swim-app/shared";

import { eventCuts, formatSecondsToGo } from "@/lib/eventCuts";
import { courseShort, eventName } from "@/lib/swimLabels";
import { CARD, TEXT_LINK } from "../cardStyles";
import { formatAxisDate, formatDayMonth } from "../helpers";
import SwimmerIcon from "../SwimmerIcon";
import PillSelect from "../PillSelect";
import { formatTimeTick } from "./chartScale";
import { timedSwims } from "./swims";
import ValueChart, { type ChartLine } from "./ValueChart";

interface TimeProgressionProps {
  block: TimesViewCourseBlock;
  event: TimesViewEventCard;
  onViewStandards: () => void;
}

type SwimRange = "all" | "5" | "10";

const RANGES: { value: SwimRange; label: string }[] = [
  { value: "all", label: "All meets" },
  { value: "5", label: "Last 5 swims" },
  { value: "10", label: "Last 10 swims" },
];

export default function TimeProgression({ block, event, onViewStandards }: TimeProgressionProps) {
  const [range, setRange] = useState<SwimRange>("all");
  const allSwims = timedSwims(event.history);
  const swims = range === "all" ? allSwims : allSwims.slice(-Number(range));
  const cuts = eventCuts(event, block.sets);
  const shownBest = Math.min(...swims.map((swim) => swim.timeHundredths));
  const bestSwimId = swims.find((swim) => swim.timeHundredths === shownBest)?.swimId;
  const isPersonalBest = shownBest === event.bestTimeHundredths;

  const lines: ChartLine[] = [];
  if (cuts?.next && cuts.secondsToNext !== null) {
    lines.push({
      value: cuts.next.cutHundredths / 100,
      label: `Next cut · ${cuts.next.levelName} ${cuts.next.cutString} · ${formatSecondsToGo(cuts.secondsToNext)} to go`,
      tone: "next",
    });
  }
  if (cuts?.current) {
    lines.push({
      value: cuts.current.cutHundredths / 100,
      label: `Current cut · ${cuts.current.levelName} ${cuts.current.cutString}`,
      tone: "current",
    });
  }

  return (
    <section aria-labelledby="times-progression-heading" className={`${CARD} min-w-0`}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 id="times-progression-heading" className="text-lg text-heading">
            Time progression
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            <b className="text-heading">{eventName(event)}</b> · {courseShort(block.course)} ·{" "}
            {allSwims.length} {allSwims.length === 1 ? "swim" : "swims"}
          </p>
        </div>
        {allSwims.length > 5 && (
          <PillSelect label="Meets shown" options={RANGES} value={range} onChange={setRange} />
        )}
      </div>
      {swims.length === 0 ? (
        <p className="text-sm text-text-secondary">
          No time to chart yet. Disqualified swims don&apos;t count.
        </p>
      ) : (
        <ValueChart
          description={`${eventName(event)} meet times: ${swims
            .map((swim) => `${formatDayMonth(swim.swumOn)} ${formatSwimTime(swim.timeHundredths)}`)
            .join(", ")}`}
          formatTick={formatTimeTick}
          points={swims.map((swim) => {
            const time = formatSwimTime(swim.timeHundredths);
            const isBest = isPersonalBest && swim.swimId === bestSwimId;
            return {
              key: swim.swimId,
              date: formatAxisDate(swim.swumOn),
              value: swim.timeHundredths / 100,
              description: `${swim.meetName ?? "Meet"}, ${formatDayMonth(swim.swumOn)}: ${time}`,
              ...(isBest && { label: `${time} PB`, tone: "best" as const }),
            };
          })}
          lines={lines}
        />
      )}
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-text-secondary">
        {isPersonalBest && (
          <li className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="h-2 w-2 rounded-full bg-pb" />
            Fastest swim
          </li>
        )}
        {cuts?.next && (
          <li className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="w-4 border-t-2 border-dashed border-cut" />
            Next cut
          </li>
        )}
        {cuts?.current && (
          <li className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="w-4 border-t border-cut" />
            Current cut
          </li>
        )}
        <li>Faster times appear higher</li>
      </ul>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 border-t border-border pt-2 text-sm text-text-secondary">
        <span>
          {cuts === null ? (
            "No cut for this event"
          ) : (
            <>
              Cuts from <b className="text-heading">{cuts.set.name}</b>
              {cuts.set.ageGroupLabel && ` · ${cuts.set.ageGroupLabel}`} ·{" "}
              {courseShort(block.course)}
            </>
          )}
        </span>
        <button type="button" onClick={onViewStandards} className={TEXT_LINK}>
          View time standards
          <SwimmerIcon name="chevronRight" size={14} />
        </button>
      </div>
    </section>
  );
}
