import Link from "next/link";

import { laDateOfIso } from "@/components/CoachTimePicker/helpers";
import { formatDollars } from "@/lib/formatDollars";
import BookingCard from "./BookingCard";
import DetailRows, { type DetailRow } from "./DetailRows";
import SwimmerLine from "./SwimmerLine";
import {
  familyLabel,
  familyShortName,
  formatDateAndTime,
  type BookedResult,
} from "./helpers";
import styles from "./DoneStep.module.css";

interface Props {
  booked: BookedResult;
  householdName: string;
  swimmerNames: string[];
  // Balance after this booking. Null when it isn't known.
  newBalanceCents: number | null;
  onBookAnother: () => void;
}

const PRIMARY =
  "inline-flex min-h-[52px] flex-1 items-center justify-center rounded-button bg-button-primary-background px-5 text-center text-base font-bold text-button-primary-text transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] motion-reduce:transition-none";
const OUTLINE =
  "inline-flex min-h-[52px] flex-1 items-center justify-center rounded-button border border-card-raised-border px-5 text-center text-base font-bold text-heading transition-[background-color,transform] duration-150 hover:bg-card-inset-bg active:scale-[0.97] motion-reduce:transition-none";

export default function DoneStep({
  booked,
  householdName,
  swimmerNames,
  newBalanceCents,
  onBookAnother,
}: Props) {
  const family = familyLabel(householdName);
  const lessonCount = booked.dates.length;
  const isSingle = lessonCount === 1;
  const firstDate = booked.dates[0];
  const poolNames = Array.from(new Set(booked.dates.map((date) => date.locationName)));
  const hasOnePool = poolNames.length === 1;

  const rows: DetailRow[] = [
    ...(isSingle && firstDate !== undefined
      ? [{ label: "When", value: formatDateAndTime(firstDate.startsAt) }]
      : []),
    { label: "Length", value: `${booked.durationMinutes} min` },
    ...(hasOnePool ? [{ label: "Pool", value: poolNames[0] }] : []),
    ...(booked.chargeType === "free"
      ? [{ label: "Payment", value: isSingle ? "Free lesson" : "Free lessons" }]
      : [
          { label: "Charged", value: `${formatDollars(booked.chargedCents)} from balance` },
          ...(newBalanceCents !== null
            ? [{ label: "New balance", value: formatDollars(newBalanceCents) }]
            : []),
        ]),
  ];

  return (
    <BookingCard labelledBy="done-heading" className="mx-auto w-full max-w-[560px] tablet:p-9">
      <div className={`${styles.stagger} text-center`}>
        <span
          aria-hidden="true"
          className="mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full bg-pill-countdown-background text-pill-countdown-text"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </span>
        <h2 id="done-heading" tabIndex={-1} className="mt-4 text-3xl text-heading outline-none">
          {isSingle ? "Lesson booked" : `${lessonCount} lessons booked`}
        </h2>
        <p className="mt-2 text-sm text-text-secondary">
          {isSingle
            ? `The ${family} gets a confirmation email with a calendar invite.`
            : `The ${family} gets one email with every date.`}
        </p>
      </div>

      <div className={`${styles.stagger} mt-6`}>
        <div className="rounded-[14px] bg-card-inset-bg p-4">
          <SwimmerLine names={swimmerNames} detailLine={family} />
        </div>
        {!isSingle && (
          <ul aria-label="Booked dates" className="divide-y divide-card-raised-border border-b border-card-raised-border">
            {booked.dates.map((date) => (
              <li key={date.startsAt} className="flex items-baseline justify-between gap-4 py-3 text-sm">
                <span className="font-bold tabular-nums text-heading">
                  {formatDateAndTime(date.startsAt)}
                </span>
                {!hasOnePool && (
                  <span className="text-right text-text-secondary">{date.locationName}</span>
                )}
              </li>
            ))}
          </ul>
        )}
        <DetailRows rows={rows} />
      </div>

      <div className={`${styles.stagger} mt-5 flex flex-col items-center gap-2`}>
        <div className="flex w-full flex-col gap-3 tablet:flex-row">
          {isSingle ? (
            <Link href={`/coach/lessons/${booked.lessonIds[0]}`} className={PRIMARY}>
              View lesson
            </Link>
          ) : (
            <Link
              href={
                firstDate === undefined
                  ? "/coach/schedule"
                  : `/coach/schedule?date=${laDateOfIso(firstDate.startsAt)}`
              }
              className={PRIMARY}
            >
              View schedule
            </Link>
          )}
          <button type="button" onClick={onBookAnother} className={OUTLINE}>
            Book another for {familyShortName(householdName)}
          </button>
        </div>
        <Link
          href="/coach/schedule"
          className="inline-flex min-h-11 items-center text-sm font-bold text-link hover:text-link-hover"
        >
          Back to schedule
        </Link>
      </div>
    </BookingCard>
  );
}
