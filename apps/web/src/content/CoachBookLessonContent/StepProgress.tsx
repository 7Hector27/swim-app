import type { BookingStep } from "./helpers";

interface Props {
  step: BookingStep;
}

const STEPS: { id: BookingStep; label: string }[] = [
  { id: "who", label: "Who" },
  { id: "when", label: "When" },
  { id: "done", label: "Done" },
];

// Who, When, Done row under the page title. Finished steps get a check.
export default function StepProgress({ step }: Props) {
  const currentIndex = STEPS.findIndex((candidate) => candidate.id === step);
  return (
    <ol aria-label="Booking steps" className="flex items-center gap-2.5 tablet:gap-3">
      {STEPS.map((candidate, index) => {
        const isCurrent = index === currentIndex;
        const isFinished = index < currentIndex;
        return (
          <li
            key={candidate.id}
            aria-current={isCurrent ? "step" : undefined}
            className="flex items-center gap-2.5 tablet:gap-3"
          >
            {index > 0 && (
              <span aria-hidden="true" className="h-px w-6 bg-divider-section tablet:w-8" />
            )}
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className={`inline-flex h-6 w-6 flex-none items-center justify-center rounded-full text-xs font-extrabold ${
                  isCurrent || isFinished
                    ? "bg-accent-on-section text-section"
                    : "border border-divider-section text-text-secondary-on-section"
                }`}
              >
                {isFinished ? <CheckIcon /> : index + 1}
              </span>
              <span
                className={`text-sm ${
                  isCurrent
                    ? "font-bold text-text-on-section"
                    : "font-semibold text-text-secondary-on-section"
                }`}
              >
                {candidate.label}
                {isFinished && <span className="sr-only"> (finished)</span>}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function CheckIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
