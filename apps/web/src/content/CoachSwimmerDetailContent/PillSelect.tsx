"use client";

import { PRESS } from "./cardStyles";
import SwimmerIcon from "./SwimmerIcon";

interface PillSelectProps<Value extends string> {
  label: string;
  // Shown inside the pill. Without it the label is for screen readers only.
  showLabel?: boolean;
  options: { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
  // "soft" is filled and as wide as the chosen option.
  tone?: "outlined" | "soft";
  disabled?: boolean;
}

const TONES = {
  outlined: { pill: "border border-border bg-surface-raised", select: "" },
  soft: { pill: `bg-surface-soft ${PRESS}`, select: "field-sizing-content" },
};

// A native select dressed as a pill.
export default function PillSelect<Value extends string>({
  label,
  showLabel = false,
  options,
  value,
  onChange,
  tone = "outlined",
  disabled = false,
}: PillSelectProps<Value>) {
  return (
    <label
      className={`${TONES[tone].pill} relative inline-flex flex-none items-center rounded-full text-sm font-bold text-heading has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus-ring`}
    >
      <span className={showLabel ? "pl-4" : "sr-only"}>{label}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value as Value)}
        className={`${TONES[tone].select} min-h-11 appearance-none bg-transparent pr-10 font-bold outline-none ${showLabel ? "pl-1.5" : "pl-4"}`}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} className="bg-surface-raised text-text">
            {option.label}
          </option>
        ))}
      </select>
      <span className="pointer-events-none absolute right-4">
        <SwimmerIcon name="chevronDown" size={14} />
      </span>
    </label>
  );
}
