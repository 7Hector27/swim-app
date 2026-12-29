import {
  formatDateShort,
  formatLessonTime,
  laDateOfIso,
} from "@/components/CoachTimePicker/helpers";
import { formatDateAndTime } from "./helpers";

interface Props {
  // Start times (UTC ISO) in order.
  picks: readonly string[];
  // Why a pick can't be booked, by start time.
  problems: ReadonlyMap<string, string>;
  // Pool a pick was moved to because the chosen one is closed that day.
  movedTo: ReadonlyMap<string, string>;
  onRemove: (startsAt: string) => void;
}

// Every Several dates pick, each with a remove button.
export default function PickList({ picks, problems, movedTo, onRemove }: Props) {
  if (picks.length === 0) {
    return <p className="py-3 text-sm text-text-secondary">Tap a time to add a lesson.</p>;
  }
  return (
    <>
      <ul aria-label="Picked dates">
        {picks.map((startsAt) => {
          const problem = problems.get(startsAt);
          const movedPool = movedTo.get(startsAt);
          return (
            <li
              key={startsAt}
              className="flex items-center justify-between gap-3 border-b border-card-raised-border py-1 last:border-b-0"
            >
              <div className="min-w-0 text-sm tabular-nums text-text-secondary">
                <p>
                  <span className="font-bold text-heading">
                    {formatDateShort(laDateOfIso(startsAt))}
                  </span>
                  {` · ${formatLessonTime(startsAt)}`}
                </p>
                {problem !== undefined && (
                  <p className="font-semibold text-pending-text">{problem}</p>
                )}
                {movedPool !== undefined && <p>At {movedPool}. The pool you picked is closed.</p>}
              </div>
              <button
                type="button"
                aria-label={`Remove ${formatDateAndTime(startsAt)}`}
                onClick={() => onRemove(startsAt)}
                className="-mr-3 inline-flex h-11 w-11 flex-none items-center justify-center rounded-full text-text-secondary transition-[background-color,transform] duration-150 hover:bg-card-inset-bg hover:text-heading active:scale-[0.97] motion-reduce:transition-none"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </li>
          );
        })}
      </ul>
      {problems.size > 0 && (
        <p role="alert" className="mt-1 text-sm text-text-secondary">
          Remove the flagged dates to book the rest. Times outside your open hours can only be booked
          with One lesson.
        </p>
      )}
    </>
  );
}
