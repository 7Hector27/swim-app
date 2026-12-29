import type { LessonDurationMinutes } from "@swim-app/shared";

import { isSlotInSelection } from "@/content/BookCalendarContent/helpers";
import { formatLessonTime } from "./helpers";

interface Props {
  // Start times (UTC ISO) in order.
  starts: readonly string[];
  selectedStarts: readonly string[];
  // How long the lesson runs. Every slot it covers lights up.
  durationMinutes: LessonDurationMinutes;
  // The time a lesson being moved has now. Shown, but not pickable.
  currentStartsAt?: string;
  onPick: (startsAt: string) => void;
}

// Open times for one day: three across on phone, five from tablet up.
export default function TimeButtons({
  starts,
  selectedStarts,
  durationMinutes,
  currentStartsAt,
  onPick,
}: Props) {
  return (
    <div className="grid grid-cols-3 gap-2 tablet:grid-cols-5" role="group" aria-label="Open times">
      {starts.map((startsAt) => {
        const isCovered = selectedStarts.some((selectedStart) =>
          isSlotInSelection(startsAt, selectedStart, durationMinutes),
        );
        const isCurrent = startsAt === currentStartsAt;
        return (
          <button
            key={startsAt}
            type="button"
            disabled={isCurrent}
            {...(isCurrent && { "aria-label": `${formatLessonTime(startsAt)}, current time` })}
            aria-pressed={selectedStarts.includes(startsAt)}
            data-covered={isCovered}
            onClick={() => onPick(startsAt)}
            className={`min-h-[46px] whitespace-nowrap rounded-[12px] px-1 text-sm font-bold tabular-nums transition-[background-color,color,transform] duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 tablet:text-base ${
              isCurrent ? "border border-dashed disabled:active:scale-100" : ""
            } ${
              isCovered
                ? "bg-ink text-background dark:bg-accent dark:text-on-accent"
                : isCurrent
                  ? "border-accent text-accent"
                  : "bg-card-inset-bg text-heading hover:bg-border"
            }`}
          >
            {formatLessonTime(startsAt)}
          </button>
        );
      })}
    </div>
  );
}
