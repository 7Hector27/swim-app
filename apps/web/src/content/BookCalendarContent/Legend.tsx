"use client";

// Legend under the week grid. Three labels with small color swatches that
// match the slot-cell states: Open (surface-soft), Your pick (heading /
// background invert), Full or closed (line-through text-secondary).
// Design tokens only so it stays consistent in light and dark.

interface SwatchProps {
  className: string;
  label: string;
}

function Swatch({ className, label }: SwatchProps) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className={`inline-block h-3 w-3 rounded-sm ${className}`}
      />
      <span>{label}</span>
    </span>
  );
}

export default function Legend() {
  return (
    <div
      className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-secondary"
      data-testid="calendar-legend"
    >
      <Swatch className="bg-surface-soft border border-border" label="Open" />
      <Swatch className="bg-heading" label="Your pick" />
      <Swatch
        className="bg-surface-soft border border-border opacity-50"
        label="Full or closed"
      />
    </div>
  );
}
