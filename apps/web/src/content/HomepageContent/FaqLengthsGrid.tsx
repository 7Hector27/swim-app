// FAQ grid showing which (group size x duration) lesson shapes a parent
// can book online. Lengths and prices come from the shared rate card
// (LENGTHS_ALLOWED_BY_GROUP + priceForLesson). 4-swimmer by 60 is the
// "by arrangement" state: the rate card allows the shape, but it is
// also gated at the household level on allow_four_kid_lessons
// (packages/shared pricing.ts), so the FAQ shows the price with a
// chat icon and nudges families to message before booking.
//
// Lives inside the /faq "How long is a lesson?" answer only (homepage
// FAQ never includes it, and the group lessons answer points here
// rather than duplicating the grid). Colors + typography resolve from
// the on-section tokens; on /faq those are remapped to theme-aware
// values by the accordion's onPage class, so the grid reads correctly in
// both light and dark modes. Uses a <table> with table-fixed layout so
// the colgroup widths apply, and keeps the chip styles on a <div>
// inside each <td>. Flex utilities on a <td> itself would override
// display:table-cell and collapse the row into the first column.

import {
  LENGTHS_ALLOWED_BY_GROUP,
  priceForLesson,
  SWIMMER_COUNTS,
  type LessonDurationMinutes,
  type SwimmerCount,
} from "@swim-app/shared";

import { formatPrice } from "@/lib/formatPrice";

const DURATIONS: readonly LessonDurationMinutes[] = [30, 45, 60];

type CellState = "yes" | "ask" | "no";

function cellStateFor(
  group: SwimmerCount,
  duration: LessonDurationMinutes,
): CellState {
  if (!LENGTHS_ALLOWED_BY_GROUP[group].includes(duration)) return "no";
  // 4-swimmer lessons sit behind allow_four_kid_lessons at the household
  // level (packages/shared pricing.ts). Show the price with a chat icon
  // so parents can see the rate and know to message first.
  if (group === 4) return "ask";
  return "yes";
}

function groupLabel(count: SwimmerCount): string {
  return `${count} ${count === 1 ? "swimmer" : "swimmers"}`;
}

const GROUP_ICONS: Record<SwimmerCount, () => React.JSX.Element> = {
  1: UserIcon,
  2: UsersIcon,
  3: UsersGroupIcon,
  4: UsersPlusIcon,
};

export default function FaqLengthsGrid() {
  return (
    <div>
      <p className="text-text-secondary-on-section leading-relaxed text-sm mb-3">
        Siblings from the same family can share a lesson. Here&rsquo;s what you
        can book online.
      </p>

      <table
        className="w-full table-fixed text-sm border-separate"
        style={{ borderSpacing: "6px" }}
        aria-label="Which lesson lengths work for which group sizes"
      >
        <colgroup>
          <col style={{ width: "34%" }} />
          <col style={{ width: "22%" }} />
          <col style={{ width: "22%" }} />
          <col style={{ width: "22%" }} />
        </colgroup>
        <thead>
          <tr>
            <th aria-hidden="true" />
            {DURATIONS.map((minutes) => (
              <th
                key={minutes}
                scope="col"
                className="text-center text-xs font-normal text-text-secondary-on-section pb-1"
              >
                {minutes} min
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {SWIMMER_COUNTS.map((count) => {
            const Icon = GROUP_ICONS[count];
            return (
              <tr key={count}>
                <th
                  scope="row"
                  className="text-left font-normal text-text-on-section whitespace-nowrap align-middle"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Icon />
                    {groupLabel(count)}
                  </span>
                </th>
                {DURATIONS.map((duration) => (
                  <Cell key={duration} group={count} duration={duration} />
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>

      <div
        role="list"
        aria-label="Legend"
        className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3 text-xs text-text-secondary-on-section"
      >
        <span role="listitem" className="inline-flex items-center gap-1.5">
          <CheckIcon className="text-accent-on-section" /> Book online
        </span>
        <span role="listitem" className="inline-flex items-center gap-1.5">
          <MessageIcon className="text-accent-on-section" /> By arrangement, requires my approval
        </span>
        <span role="listitem" className="inline-flex items-center gap-1.5">
          <DashIcon /> Not available
        </span>
      </div>
    </div>
  );
}

function Cell({
  group,
  duration,
}: {
  group: SwimmerCount;
  duration: LessonDurationMinutes;
}) {
  const state = cellStateFor(group, duration);
  const priceCents = priceForLesson(duration, group);
  const priceText = formatPrice(priceCents);

  // Chip styles live on the <div> so the <td> keeps display:table-cell
  // and the three cells sit in their columns. Flex utilities on the
  // <td> itself would collapse the row.
  const chipBase =
    "rounded-md flex flex-col items-center justify-center gap-0.5 min-h-[46px] px-1 py-2";

  if (state === "yes") {
    return (
      <td
        aria-label={`${groupLabel(group)}, ${duration} minutes, ${priceText}, bookable online`}
        className="p-0 align-middle"
      >
        <div className={`${chipBase} bg-accent-on-section/10 text-accent-on-section`}>
          <CheckIcon />
          <span className="text-xs font-semibold text-text-on-section">{priceText}</span>
        </div>
      </td>
    );
  }

  if (state === "ask") {
    return (
      <td
        aria-label={`${groupLabel(group)}, ${duration} minutes, ${priceText}, by arrangement, requires my approval`}
        className="p-0 align-middle"
      >
        <div className={`${chipBase} border border-accent-on-section text-accent-on-section`}>
          <MessageIcon />
          <span className="text-xs font-semibold text-text-on-section">{priceText}</span>
        </div>
      </td>
    );
  }

  return (
    <td
      aria-label={`${groupLabel(group)}, ${duration} minutes, not available`}
      className="p-0 align-middle"
    >
      <div
        className={`${chipBase} border border-dashed border-divider-section text-text-secondary-on-section`}
      >
        <DashIcon />
      </div>
    </td>
  );
}

// ── Icons ────────────────────────────────────────────────────────────────
//
// Inline SVGs sized 14px, all drawn with `currentColor` so the tinted
// row headers and the legend inherit color from the surrounding
// text/accent classes. Group icons scale from 1 figure to a group-with-
// plus, mirroring the Tabler user / users / users-group / users-plus
// metaphors in the mock without adding an icon-font dependency.

function UserIcon() {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-text-secondary-on-section"
    >
      <circle cx="8" cy="5.5" r="2.5" />
      <path d="M3 14c0-2.5 2.2-4.5 5-4.5s5 2 5 4.5" />
    </svg>
  );
}

function UsersIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="14"
      viewBox="0 0 20 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-text-secondary-on-section"
    >
      <circle cx="7" cy="5.5" r="2.5" />
      <path d="M2 14c0-2.5 2.2-4.5 5-4.5s5 2 5 4.5" />
      <circle cx="14" cy="6" r="2" />
      <path d="M11.5 11.5c.7-.6 1.6-1 2.5-1 2 0 3.5 1.6 3.5 3.5" />
    </svg>
  );
}

function UsersGroupIcon() {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="14"
      viewBox="0 0 22 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-text-secondary-on-section"
    >
      <circle cx="8" cy="5.5" r="2.25" />
      <path d="M3 14c0-2.5 2.2-4.5 5-4.5s5 2 5 4.5" />
      <circle cx="15.5" cy="5.75" r="1.75" />
      <path d="M13.5 11.3c.5-.5 1.2-.8 2-.8 2 0 3.5 1.6 3.5 3.5" />
      <circle cx="4.25" cy="5.75" r="1.75" />
      <path d="M1.5 14c0-1.9 1.5-3.5 3.5-3.5" />
    </svg>
  );
}

function UsersPlusIcon() {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="14"
      viewBox="0 0 22 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-text-secondary-on-section"
    >
      <circle cx="7" cy="5.5" r="2.25" />
      <path d="M2 14c0-2.5 2.2-4.5 5-4.5s5 2 5 4.5" />
      <circle cx="14" cy="6" r="1.75" />
      <path d="M11.5 11.5c.5-.4 1.2-.7 2-.7 1.3 0 2.4.7 3 1.75" />
      <line x1="18" y1="13.5" x2="21" y2="13.5" />
      <line x1="19.5" y1="12" x2="19.5" y2="15" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className ?? ""}`}
    >
      <polyline points="3,8.5 6.5,12 13,4.5" />
    </svg>
  );
}

function DashIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      className="shrink-0"
    >
      <line x1="4" y1="8" x2="12" y2="8" />
    </svg>
  );
}

function MessageIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className ?? ""}`}
    >
      <path d="M2.5 7.5c0-3 2.3-5 5.5-5s5.5 2 5.5 5-2.3 5-5.5 5c-.7 0-1.4-.1-2-.3L3 13.5l.8-2.3c-.8-.9-1.3-2-1.3-3.7Z" />
    </svg>
  );
}
