interface PillSwitchProps<Value extends string> {
  label: string;
  options: readonly { value: Value; label: string; disabled?: boolean }[];
  value: Value;
  // "soft" is quieter, for a switch inside a card.
  tone?: "strong" | "soft";
  onChange: (value: Value) => void;
}

const TONES = {
  strong: {
    track: "border-border bg-surface-raised",
    option:
      "text-text hover:text-accent aria-pressed:bg-pill-owner-background aria-pressed:text-pill-owner-text",
  },
  soft: {
    track: "border-transparent bg-surface-soft",
    option:
      "text-text-secondary hover:text-text aria-pressed:bg-surface-raised aria-pressed:text-text",
  },
} as const;

// One choice out of a few, shown side by side.
export default function PillSwitch<Value extends string>({
  label,
  options,
  value,
  tone = "strong",
  onChange,
}: PillSwitchProps<Value>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`${TONES[tone].track} flex w-fit flex-none rounded-full border p-1`}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          disabled={option.disabled}
          onClick={() => onChange(option.value)}
          className={`${TONES[tone].option} min-h-11 min-w-11 rounded-full px-3.5 text-sm font-bold whitespace-nowrap transition-colors duration-150 disabled:pointer-events-none disabled:opacity-40`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
