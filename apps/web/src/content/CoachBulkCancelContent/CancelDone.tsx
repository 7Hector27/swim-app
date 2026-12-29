import Link from "next/link";
import type { BulkCancelConfirmResponse } from "@swim-app/shared";
import RaisedCard from "./RaisedCard";
import { countLabel } from "./helpers";

interface Props {
  result: BulkCancelConfirmResponse;
  scheduleHref: string;
}

export default function CancelDone({ result, scheduleHref }: Props) {
  const lines = [
    `${countLabel(result.canceledLessonCount, "lesson", "lessons")} canceled`,
    `${countLabel(result.declinedLessonCount, "request", "requests")} declined`,
    `${countLabel(result.affectedHouseholdCount, "family", "families")} emailed`,
    ...(result.blockApplied ? ["Time blocked"] : []),
  ];

  return (
    <RaisedCard title="All set">
      <ul role="status" className="mt-3 flex flex-col divide-y divide-border">
        {lines.map((line) => (
          <li key={line} className="py-3 text-[15px] font-semibold text-text">
            {line}
          </li>
        ))}
      </ul>
      <Link
        href={scheduleHref}
        className="mt-3 inline-flex min-h-11 items-center justify-center rounded-button bg-button-primary-background px-5 text-sm font-bold text-button-primary-text transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] motion-reduce:transition-none"
      >
        Back to schedule
      </Link>
    </RaisedCard>
  );
}
