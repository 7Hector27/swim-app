import Link from "next/link";
import type { MeetListItem } from "@swim-app/shared";

import { dateBlockParts, meetDatesLabel } from "@/lib/meetLabels";
import { courseShort } from "@/lib/swimLabels";

import { meetStatChips, type MeetStatChip } from "./helpers";
import MeetRowMenu from "./MeetRowMenu";

interface MeetRowProps {
  meet: MeetListItem;
  onEdit: () => void;
  onDelete: () => void;
}

const CHIP_TONES: Record<MeetStatChip["tone"], string> = {
  neutral: "bg-surface-soft text-text",
  pb: "bg-pill-countdown-background text-pill-countdown-text",
  cut: "bg-cut-background text-cut-text",
  dq: "bg-danger/12 text-danger",
};

export default function MeetRow({ meet, onEdit, onDelete }: MeetRowProps) {
  const dateBlock = dateBlockParts(meet.startDate);

  return (
    <li className="relative flex items-start gap-3.5 py-4 tablet:items-center">
      <div
        aria-hidden="true"
        className="flex h-14 w-14 flex-none flex-col items-center justify-center rounded-xl bg-surface-soft"
      >
        <span className="text-[0.6875rem] leading-none font-bold tracking-wide text-text-secondary uppercase">
          {dateBlock.month}
        </span>
        <span className="mt-0.5 font-heading text-xl leading-none font-semibold text-heading">
          {dateBlock.day}
        </span>
      </div>
      <div className="min-w-0 flex-1">
        {/* The link covers the whole row; the menu sits above it. */}
        <Link
          href={`/coach/meets/${meet.id}`}
          className="font-bold break-words text-text after:absolute after:inset-0 hover:text-link"
        >
          {meet.name}
        </Link>
        <p className="text-sm text-text-secondary">
          {meetDatesLabel(meet.startDate, meet.endDate)},{" "}
          {courseShort(meet.course)}
        </p>
        <ul className="mt-1.5 flex flex-wrap gap-1.5">
          {meetStatChips(meet).map((chip) => (
            <li
              key={chip.tone}
              className={`${CHIP_TONES[chip.tone]} rounded-full px-2.5 py-1 text-xs font-bold`}
            >
              {chip.label}
            </li>
          ))}
        </ul>
      </div>
      <svg
        width="8"
        height="12"
        viewBox="0 0 8 12"
        fill="none"
        aria-hidden="true"
        className="mr-2 hidden flex-none text-text tablet:block"
      >
        <path
          d="M1.5 1l5 5-5 5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      <MeetRowMenu meetName={meet.name} onEdit={onEdit} onDelete={onDelete} />
    </li>
  );
}
