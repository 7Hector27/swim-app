import type { ReactNode } from "react";

export type StatChipTone = "neutral" | "pb" | "cut" | "dq";

interface StatChipProps {
  tone: StatChipTone;
  children: ReactNode;
}

const TONES: Record<StatChipTone, string> = {
  neutral: "bg-surface-soft text-text",
  pb: "bg-pill-countdown-background text-pill-countdown-text",
  cut: "bg-cut-background text-cut-text",
  dq: "bg-danger/12 text-danger",
};

// The chips on the Meets screens: counts, live tags and results.
export default function StatChip({ tone, children }: StatChipProps) {
  return (
    <span
      className={`${TONES[tone]} inline-flex rounded-full px-2.5 py-1 text-xs font-bold`}
    >
      {children}
    </span>
  );
}
