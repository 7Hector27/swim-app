"use client";

import { useId } from "react";
import type { ReactNode } from "react";

// Shared on/off switch used wherever a setting toggles between two
// states. Visuals mirror the inline switch pattern in ClaimContent so
// nothing changes for the user — the extraction just lets other
// surfaces stop re-rolling the markup.
//
// Caller passes a `label` (bold heading), an optional `description`
// (muted second line), the controlled `checked` value, and `onChange`.
// The component owns the pill + thumb geometry, the 44px tap target,
// the accent / border state colors, and the focus-ring treatment.

interface Props {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  "data-testid"?: string;
}

export default function ToggleSwitch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  "data-testid": testId,
}: Props) {
  const descId = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-describedby={description ? descId : undefined}
      onClick={() => onChange(!checked)}
      disabled={disabled}
      {...(testId !== undefined ? { "data-testid": testId } : {})}
      className="w-full flex items-start justify-between gap-3 min-h-11 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-md disabled:opacity-60 disabled:cursor-default"
    >
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-extrabold text-heading">
          {label}
        </span>
        {description !== undefined && (
          <span
            id={descId}
            className="block text-xs text-text-secondary mt-0.5"
          >
            {description}
          </span>
        )}
      </span>
      <span
        aria-hidden="true"
        className={`flex-none w-[46px] h-7 rounded-full p-[3px] box-border inline-flex transition-colors duration-200 motion-reduce:transition-none ${
          checked ? "bg-accent justify-end" : "bg-border justify-start"
        }`}
      >
        <span className="block w-[22px] h-[22px] rounded-full bg-text-on-section" />
      </span>
    </button>
  );
}
