import type { BatchMode } from "@swim-app/shared";

interface Props {
  mode: BatchMode | null;
  // On a navy section, where the accent blue is too dim to read.
  onSection?: boolean;
}

// Small pill rendered on dashboard lesson rows + lesson detail header to flag
// that a lesson was booked as part of a multi-lesson batch. Weekly vs manual
// uses different copy ("Weekly" vs "Multi-booking"). Returns null when the
// lesson wasn't part of a batch so callers can mount it unconditionally.
export default function BatchModeBadge({ mode, onSection = false }: Props) {
  if (mode === null) return null;
  const label = mode === "weekly" ? "Weekly" : "Multi-booking";
  return (
    <span
      className={`inline-flex items-center h-[22px] px-2 rounded-full border text-xs font-semibold uppercase tracking-wide ${
        onSection
          ? "border-white/40 bg-white/10 text-text-on-section"
          : "border-accent/50 bg-accent/10 text-accent"
      }`}
      aria-label={`Part of a ${label} batch`}
    >
      {label}
    </span>
  );
}
