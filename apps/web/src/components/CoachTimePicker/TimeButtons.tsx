import { formatLessonTime } from "./helpers";

interface Props {
  // Start times (UTC ISO) in order.
  starts: readonly string[];
  selectedStarts: readonly string[];
  onPick: (startsAt: string) => void;
}

// Open times for one day: three across on phone, five from tablet up.
export default function TimeButtons({ starts, selectedStarts, onPick }: Props) {
  return (
    <div className="grid grid-cols-3 gap-2 tablet:grid-cols-5" role="group" aria-label="Open times">
      {starts.map((startsAt) => {
        const isSelected = selectedStarts.includes(startsAt);
        return (
          <button
            key={startsAt}
            type="button"
            aria-pressed={isSelected}
            onClick={() => onPick(startsAt)}
            className={`min-h-[46px] whitespace-nowrap rounded-[12px] px-1 text-sm font-bold tabular-nums transition-[background-color,color,transform] duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 tablet:text-base ${
              isSelected
                ? "bg-ink text-background dark:bg-accent dark:text-on-accent"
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
