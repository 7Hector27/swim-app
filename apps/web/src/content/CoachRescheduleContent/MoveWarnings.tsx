import type { WarningList } from "@/content/CoachBookLessonContent/SummaryCard";

interface Props {
  warnings: WarningList;
}

// The limits a custom time breaks. The coach ticks each one to move anyway.
export default function MoveWarnings({ warnings }: Props) {
  return (
    <fieldset className="mt-3 rounded-[14px] bg-pending-soft p-4">
      <legend className="sr-only">Check these before moving</legend>
      <p role="alert" className="text-sm font-bold text-pending-text">
        Check these before moving
      </p>
      {warnings.keys.map((key) => (
        <label key={key} className="mt-1 flex min-h-11 items-center gap-3 text-sm text-text">
          <input
            type="checkbox"
            checked={warnings.acknowledged[key]}
            onChange={() => warnings.onToggle(key)}
            className="h-5 w-5 flex-none accent-[color:var(--color-accent)]"
          />
          {warnings.copy[key]}
        </label>
      ))}
    </fieldset>
  );
}
