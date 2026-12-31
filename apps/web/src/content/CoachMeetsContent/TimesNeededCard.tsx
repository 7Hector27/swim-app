import Link from "next/link";
import type { MeetListItem } from "@swim-app/shared";

import { cutSetLabel, meetDatesLabel } from "@/lib/meetLabels";
import { courseShort } from "@/lib/swimLabels";

interface TimesNeededCardProps {
  meet: MeetListItem;
}

export default function TimesNeededCard({ meet }: TimesNeededCardProps) {
  const percentEntered = Math.round(
    (meet.enteredCount / meet.swimmerCount) * 100,
  );

  return (
    <section
      aria-label="Times needed"
      className="flex flex-col gap-4 rounded-card border border-border bg-surface-raised p-5 tablet:flex-row tablet:items-center tablet:justify-between tablet:gap-8 tablet:p-6"
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-pending-text">Times needed</p>
        <h2 className="mt-1 text-2xl text-heading">
          <Link href={`/coach/meets/${meet.id}`} className="hover:text-link">
            {meet.name}
          </Link>
        </h2>
        <p className="mt-1 text-sm text-text-secondary">
          {[
            meetDatesLabel(meet.startDate, meet.endDate),
            courseShort(meet.course),
            cutSetLabel(meet.standardSetName),
          ].join(", ")}
        </p>
        <div className="mt-3 flex items-center gap-2.5">
          <div
            aria-hidden="true"
            className="h-2 max-w-xs flex-1 overflow-hidden rounded-full bg-surface-soft"
          >
            <div
              className="h-full rounded-full bg-accent"
              style={{ width: `${percentEntered}%` }}
            />
          </div>
          <p className="text-sm font-bold text-text">
            {meet.enteredCount} of {meet.swimmerCount} swimmers entered
          </p>
        </div>
      </div>
      <Link
        href={`/coach/meets/${meet.id}/enter`}
        className="inline-flex min-h-12 flex-none items-center justify-center rounded-button bg-button-primary-background px-6 font-bold text-button-primary-text transition-transform duration-150 active:scale-[0.97]"
      >
        Enter times
      </Link>
    </section>
  );
}
