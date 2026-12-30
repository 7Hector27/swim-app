import { PRESS } from "../cardStyles";

interface SkillTagProps {
  label: string;
  isActive: boolean;
  onToggle: () => void;
}

// The button is 44px tall, the pill inside it is smaller.
export default function SkillTag({ label, isActive, onToggle }: SkillTagProps) {
  return (
    <button
      type="button"
      aria-pressed={isActive}
      aria-label={`Show only ${label}`}
      onClick={onToggle}
      className={`${PRESS} -mb-2 inline-flex min-h-11 max-w-full items-center`}
    >
      <span
        className={`rounded-full border px-3 py-1 text-left text-xs font-bold ${
          isActive
            ? "border-ink bg-ink text-background"
            : "border-border bg-surface-raised text-heading"
        }`}
      >
        {label}
      </span>
    </button>
  );
}
