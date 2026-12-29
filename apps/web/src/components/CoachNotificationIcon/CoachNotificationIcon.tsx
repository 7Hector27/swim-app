import type { CoachNotificationIcon as IconName } from "@swim-app/shared";

interface Props {
  icon: IconName;
  // Size and radius, e.g. "h-9 w-9 rounded-[10px]".
  className: string;
}

const TILE_COLORS: Record<IconName, string> = {
  booked: "bg-pill-countdown-background text-pill-countdown-text",
  batch_booked: "bg-accent/10 text-accent",
  request: "bg-pending-soft text-pending-text",
  canceled: "bg-danger/10 text-danger",
  moved: "bg-surface-soft text-text-secondary dark:bg-card-inset-bg",
  other: "bg-surface-soft text-text-secondary dark:bg-card-inset-bg",
};

const ICON_PATHS: Record<IconName, string> = {
  booked: "M3.5 8.5l3 3 6-6.5",
  batch_booked: "M3 7.5h10v6H3zM4.25 5h7.5M5.5 2.5h5",
  request: "M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11ZM8 5.25V8l1.75 1.25",
  canceled: "M4.25 4.25l7.5 7.5M11.75 4.25l-7.5 7.5",
  moved: "M3 8h10M9 4l4 4-4 4",
  other: "M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11ZM8 7.5v3M8 5.25v.01",
};

export default function CoachNotificationIcon({ icon, className }: Props) {
  return (
    <span
      aria-hidden="true"
      data-icon={icon}
      className={`inline-flex shrink-0 items-center justify-center ${TILE_COLORS[icon]} ${className}`}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path
          d={ICON_PATHS[icon]}
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}
