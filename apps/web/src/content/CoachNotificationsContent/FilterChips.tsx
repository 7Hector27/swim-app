import type { CoachNotificationFilter } from "@swim-app/shared";

interface Props {
  active: CoachNotificationFilter;
  unreadCount: number;
  needsApprovalCount: number;
  onChange: (filter: CoachNotificationFilter) => void;
}

function withCount(label: string, count: number): string {
  return count > 0 ? `${label} · ${count}` : label;
}

export default function FilterChips({ active, unreadCount, needsApprovalCount, onChange }: Props) {
  const chips: { filter: CoachNotificationFilter; label: string }[] = [
    { filter: "all", label: "All" },
    { filter: "unread", label: withCount("Unread", unreadCount) },
    { filter: "needs_approval", label: withCount("Needs your OK", needsApprovalCount) },
    { filter: "bookings", label: "Bookings" },
    { filter: "cancellations", label: "Cancellations" },
  ];

  return (
    // The negative margin lets the row scroll to the card's edges on phone;
    // the padding keeps focus rings from being clipped.
    <div
      role="group"
      aria-label="Filter notifications"
      className="scrollbar-none -mx-[18px] flex gap-2 overflow-x-auto px-[18px] py-1 tablet:-mx-6 tablet:px-6"
    >
      {chips.map((chip) => (
        <button
          key={chip.filter}
          type="button"
          aria-pressed={active === chip.filter}
          onClick={() => onChange(chip.filter)}
          className="min-h-11 shrink-0 whitespace-nowrap rounded-button border border-border px-3.5 text-sm font-bold text-heading transition-[color,background-color,border-color,transform] duration-150 hover:border-text-secondary active:scale-[0.97] motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent"
        >
          {chip.label}
        </button>
      ))}
    </div>
  );
}
