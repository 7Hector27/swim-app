import Link from "next/link";
import type { MeetResultSwimmerCard } from "@swim-app/shared";

import StatChip from "@/components/StatChip";
import { groupLabel } from "@/lib/leaderboardLabels";
import { resultChips } from "@/lib/resultChips";

import EventResultRow, { EVENT_COLUMNS_CLASS } from "./EventResultRow";

interface SwimmerResultCardProps {
  meetId: string;
  card: MeetResultSwimmerCard;
}

export default function SwimmerResultCard({
  meetId,
  card,
}: SwimmerResultCardProps) {
  const name = `${card.firstName} ${card.lastName}`;
  const initials = `${card.firstName.charAt(0)}${card.lastName.charAt(0)}`;
  const chips = resultChips(card);

  return (
    <article className="rounded-card border border-border bg-surface-raised px-4 pt-4 pb-2 tablet:px-6 tablet:pt-5">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span
          aria-hidden="true"
          className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-surface-soft text-sm font-bold text-text uppercase"
        >
          {initials}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-xl break-words text-heading">
            <Link
              href={`/coach/swimmers/${card.swimmerId}`}
              className="hover:text-link"
            >
              {name}
            </Link>
          </h3>
          {card.ageGroup !== null && (
            <p className="text-xs text-text-secondary">
              {groupLabel({ sex: card.sex, ageGroup: card.ageGroup })}
            </p>
          )}
        </div>
        {chips.length > 0 && (
          <ul className="order-1 flex w-full flex-wrap gap-1.5 tablet:order-none tablet:w-auto">
            {chips.map((chip) => (
              <li key={chip.label}>
                <StatChip tone={chip.tone}>{chip.label}</StatChip>
              </li>
            ))}
          </ul>
        )}
        <Link
          href={`/coach/meets/${meetId}/enter?swimmer=${card.swimmerId}&mode=edit`}
          aria-label={`Edit times for ${name}`}
          className="inline-flex min-h-11 flex-none items-center px-2 text-sm font-bold text-link hover:text-link-hover"
        >
          Edit times
        </Link>
      </header>

      {/* Phones and screen readers get these labels on every value instead. */}
      <div
        aria-hidden="true"
        className={`${EVENT_COLUMNS_CLASS} mt-3 hidden border-b border-border pb-2 text-xs font-bold text-text-secondary tablet:grid`}
      >
        <span>Event</span>
        <span>Time</span>
        <span>Vs. best before this meet</span>
        <span>Next cut</span>
        <span className="text-right">Cut</span>
      </div>
      <ul className="mt-1 divide-y divide-border tablet:mt-0">
        {card.events.map((event) => (
          <EventResultRow key={event.swimId} event={event} />
        ))}
      </ul>
    </article>
  );
}
