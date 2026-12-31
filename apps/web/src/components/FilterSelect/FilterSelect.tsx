interface FilterSelectProps {
  label: string;
  value: string;
  options: { value: string; label: string; title?: string }[];
  // The surface it sits on.
  tone?: "page" | "section";
  // "fitted" takes the width of the chosen option, "box" has square corners.
  shape?: "pill" | "fitted" | "box";
  onChange: (value: string) => void;
}

const TONES = {
  page: "border-border bg-surface-raised text-text",
  section: "border-text-secondary-on-section bg-section text-text-on-section",
} as const;

const SHAPES = {
  pill: "rounded-full",
  fitted: "field-sizing-content rounded-full",
  box: "field-sizing-content rounded-xl",
} as const;

// A native select with the site's border and chevron.
export default function FilterSelect({
  label,
  value,
  options,
  tone = "page",
  shape = "pill",
  onChange,
}: FilterSelectProps) {
  return (
    <span className="relative max-w-full flex-none">
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`${TONES[tone]} ${SHAPES[shape]} h-11 max-w-full cursor-pointer appearance-none border pr-9 pl-4 text-sm font-bold`}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} title={option.title}>
            {option.label}
          </option>
        ))}
      </select>
      <svg
        width="12"
        height="8"
        viewBox="0 0 12 8"
        fill="none"
        aria-hidden="true"
        className={`pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 ${
          tone === "page" ? "text-text" : "text-text-on-section"
        }`}
      >
        <path
          d="M1 1.5l5 5 5-5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
