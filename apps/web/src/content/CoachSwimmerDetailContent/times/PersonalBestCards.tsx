import type { TimesViewCourseBlock, TimesViewEventCard } from "@swim-app/shared";

import SwimTag from "@/components/SwimTag";
import { cutTagLabel, eventCuts } from "@/lib/eventCuts";
import { eventKeyOf, eventName } from "@/lib/swimLabels";
import SwimmerIcon from "../SwimmerIcon";
import { droppedSinceFirst, timedSwims } from "./swims";

interface PersonalBestCardsProps {
  block: TimesViewCourseBlock;
  activeKey: string;
  onPick: (eventKey: string) => void;
}

export default function PersonalBestCards({ block, activeKey, onPick }: PersonalBestCardsProps) {
  const latestMeetDate = block.events
    .flatMap((event) => event.history.map((row) => row.swumOn))
    .reduce((latest, date) => (date > latest ? date : latest), "");

  return (
    <div className="mx-[calc(var(--page-padding)*-1)] overflow-x-auto px-[var(--page-padding)] scrollbar-none tablet:mx-0 tablet:overflow-visible tablet:px-0">
      <div
        role="group"
        aria-label="Personal bests by event"
        className="flex gap-3 tablet:grid tablet:grid-cols-3 desktop:grid-cols-5"
      >
        {block.events.map((event) => {
          const eventKey = eventKeyOf(event);
          const cuts = eventCuts(event, block.sets);
          const dropped = droppedSinceFirst(event);
          const isActive = eventKey === activeKey;
          return (
            <button
              key={eventKey}
              type="button"
              aria-pressed={isActive}
              onClick={() => onPick(eventKey)}
              className={`flex w-48 flex-none flex-col items-start rounded-card border-2 p-4 text-left transition-transform duration-150 ease-out active:scale-[0.98] tablet:w-auto ${
                isActive ? "border-accent bg-accent/10" : "border-border bg-surface-raised"
              }`}
            >
              <span className="flex min-h-5 w-full items-center justify-between gap-2 text-sm font-bold text-heading">
                {eventName(event)}
                {event.bestSwumOn === latestMeetDate && (
                  <span className="text-pill-pending-text" title="Set at the latest meet">
                    <SwimmerIcon name="achievements" size={16} />
                    <span className="sr-only">Set at the latest meet</span>
                  </span>
                )}
              </span>
              <span className="text-2xl font-bold text-heading tabular-nums">
                {event.bestTimeString ?? "No time yet"}
              </span>
              <span className="mt-1.5 flex min-h-6 items-center">
                {event.bestTimeString === null ? (
                  <SwimTag tone="dq">DQ</SwimTag>
                ) : cuts === null ? (
                  <span className="text-xs text-text-secondary">No cut for this event</span>
                ) : (
                  <SwimTag tone="cut">{cutTagLabel(cuts)}</SwimTag>
                )}
              </span>
              <span className="mt-2 flex min-h-6 w-full items-end justify-between gap-3">
                {dropped !== null && (
                  <span className="inline-flex items-center gap-1 text-sm font-bold text-success">
                    <SwimmerIcon name="arrowDown" size={12} />
                    {dropped.toFixed(2)}s
                    <span className="sr-only"> dropped since first swim</span>
                  </span>
                )}
                <Sparkline event={event} />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const SPARK_WIDTH = 72;
const SPARK_HEIGHT = 24;
const SPARK_PADDING = 3;

function Sparkline({ event }: { event: TimesViewEventCard }) {
  const times = timedSwims(event.history).map((swim) => swim.timeHundredths);
  if (times.length < 2) return null;
  const fastest = Math.min(...times);
  const spread = Math.max(...times) - fastest || 1;
  const points = times.map((time, index) => ({
    x: SPARK_PADDING + (index / (times.length - 1)) * (SPARK_WIDTH - SPARK_PADDING * 2),
    y: SPARK_PADDING + ((time - fastest) / spread) * (SPARK_HEIGHT - SPARK_PADDING * 2),
  }));
  const last = points[points.length - 1]!;
  return (
    <svg
      aria-hidden="true"
      width={SPARK_WIDTH}
      height={SPARK_HEIGHT}
      className="ml-auto text-accent"
    >
      <polyline
        points={points.map((point) => `${point.x},${point.y}`).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <circle cx={last.x} cy={last.y} r="2.5" fill="currentColor" />
    </svg>
  );
}
