"use client";

interface SearchFieldProps {
  label: string;
  // Used on phones when the full label won't fit.
  shortPlaceholder?: string;
  value: string;
  onChange: (value: string) => void;
  shape?: "pill" | "box";
  className?: string;
}

export default function SearchField({
  label,
  shortPlaceholder,
  value,
  onChange,
  shape = "pill",
  className = "",
}: SearchFieldProps) {
  const shapeClass =
    shape === "pill"
      ? "rounded-full bg-surface-raised"
      : "rounded-xl bg-background";

  return (
    <label className={`relative block ${className}`}>
      <span className="sr-only">{label}</span>
      <svg
        width="14"
        height="14"
        viewBox="0 0 14 14"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-text-secondary"
      >
        <circle
          cx="6"
          cy="6"
          r="4.75"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <path
          d="M9.5 9.5L13 13"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
      {value === "" && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-10 -translate-y-1/2 text-sm text-text-secondary"
        >
          <span
            className={
              shortPlaceholder === undefined ? "" : "hidden tablet:inline"
            }
          >
            {label}
          </span>
          {shortPlaceholder !== undefined && (
            <span className="tablet:hidden">{shortPlaceholder}</span>
          )}
        </span>
      )}
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`${shapeClass} h-11 w-full border border-border pr-3 pl-10 text-base text-text`}
      />
    </label>
  );
}
