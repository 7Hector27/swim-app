import type { ResultFilter } from "./helpers";

interface ResultFiltersProps {
  value: ResultFilter;
  swimmerCount: number;
  onChange: (filter: ResultFilter) => void;
}

export default function ResultFilters({
  value,
  swimmerCount,
  onChange,
}: ResultFiltersProps) {
  const options: { value: ResultFilter; label: string }[] = [
    { value: "all", label: `All ${swimmerCount}` },
    { value: "pbs", label: "PBs" },
    { value: "new_cuts", label: "New cuts" },
    { value: "dq", label: "DQ" },
  ];

  return (
    <div
      role="group"
      aria-label="Filter results"
      className="flex flex-none self-start rounded-full border border-border bg-surface-raised p-1 tablet:self-auto"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className="min-h-11 min-w-11 rounded-full px-3.5 text-sm font-bold whitespace-nowrap text-text transition-colors duration-150 hover:text-accent aria-pressed:bg-pill-owner-background aria-pressed:text-pill-owner-text"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
