import type { AchievementKind } from "./achievementWording";
import { KIND_TEXT } from "./kindStyles";

interface RibbonProps {
  kind: AchievementKind;
  isEarned: boolean;
}

// Decorative. A goal's ribbon is faded until it is earned.
export default function Ribbon({ kind, isEarned }: RibbonProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 32"
      className={`${KIND_TEXT[kind]} ${isEarned ? "" : "opacity-40"} h-8 w-6 flex-none`}
      fill="currentColor"
    >
      <path opacity="0.65" d="M6.5 17 3 29l4-1.5L9.5 31 12 21l2.5 10 2.5-3.5L21 29l-3.5-12z" />
      <circle cx="12" cy="11" r="10" />
      <circle cx="12" cy="11" r="6" className="fill-none stroke-surface-raised" strokeWidth="2" />
    </svg>
  );
}
