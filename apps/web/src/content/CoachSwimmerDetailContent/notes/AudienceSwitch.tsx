import type { Audience } from "./noteViews";

interface AudienceSwitchProps {
  value: Audience;
  counts: Record<Audience, number>;
  onChange: (audience: Audience) => void;
}

const AUDIENCES: { value: Audience; label: string }[] = [
  { value: "all", label: "All" },
  { value: "private", label: "Only you" },
  { value: "family", label: "Family sees" },
];

export default function AudienceSwitch({ value, counts, onChange }: AudienceSwitchProps) {
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="sr-only">Who sees it</legend>
      <div className="inline-flex rounded-full bg-surface-soft p-1">
        {AUDIENCES.map((audience) => (
          <label
            key={audience.value}
            className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm font-bold whitespace-nowrap text-text-secondary select-none has-[:checked]:bg-surface-raised has-[:checked]:text-heading has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus-ring tablet:px-4"
          >
            <input
              type="radio"
              name="notes-audience"
              value={audience.value}
              checked={value === audience.value}
              onChange={() => onChange(audience.value)}
              className="sr-only"
            />
            {audience.label}{" "}
            <span className="font-normal tabular-nums">{counts[audience.value]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
