import Link from "next/link";
import type { MeetResultSummary } from "@swim-app/shared";

interface MeetHeaderPanelProps {
  meetId: string;
  summary: MeetResultSummary;
  onEdit: () => void;
}

const BUTTON_CLASS =
  "inline-flex min-h-12 items-center justify-center rounded-button px-5 font-bold transition-transform duration-150 active:scale-[0.97]";

// The counts and buttons on the right of the navy header.
export default function MeetHeaderPanel({
  meetId,
  summary,
  onEdit,
}: MeetHeaderPanelProps) {
  const stats = [
    { label: "PBs", value: summary.pbCount },
    { label: "New cuts", value: summary.newCutCount },
    { label: "First swims", value: summary.firstSwimCount },
    {
      label: "Entered",
      value: `${summary.enteredCount} of ${summary.swimmerCount}`,
    },
  ];

  return (
    <div className="flex flex-col gap-3 tablet:items-end">
      <dl className="flex w-full divide-x divide-divider-section rounded-card border border-divider-section bg-section text-text-on-section">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="flex-auto px-3 py-3 whitespace-nowrap"
          >
            <dt className="text-xs text-text-secondary-on-section">
              {stat.label}
            </dt>
            <dd className="font-heading text-xl leading-tight font-semibold tabular-nums">
              {stat.value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="flex gap-2">
        <Link
          href={`/coach/meets/${meetId}/enter`}
          className={`${BUTTON_CLASS} bg-accent-on-section text-medal-ink`}
        >
          Enter times
        </Link>
        <button
          type="button"
          onClick={onEdit}
          className={`${BUTTON_CLASS} border border-divider-section bg-section text-text-on-section`}
        >
          Edit meet
        </button>
      </div>
    </div>
  );
}
