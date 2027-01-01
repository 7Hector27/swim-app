import type { ReactNode } from "react";

interface SwimTagProps {
  tone: "pb" | "cut" | "dq";
  children: ReactNode;
}

const TONES: Record<SwimTagProps["tone"], string> = {
  pb: "bg-pill-pending-background text-pill-pending-text",
  cut: "bg-cut-background text-cut-text",
  dq: "border border-danger text-danger",
};

// The small tag next to a meet time.
export default function SwimTag({ tone, children }: SwimTagProps) {
  return (
    <span
      className={`${TONES[tone]} inline-flex flex-none items-center rounded-full px-2 py-0.5 text-xs font-bold whitespace-nowrap`}
    >
      {children}
    </span>
  );
}
