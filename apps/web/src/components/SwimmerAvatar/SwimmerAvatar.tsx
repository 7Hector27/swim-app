// Shared initials-tile used wherever a swimmer appears in a list row.
// Shape and color tokens match the coach roster's row avatar so the
// two surfaces stay in sync.

export type SwimmerAvatarTone = "warm" | "cool";

interface Props {
  name: string;
  tone: SwimmerAvatarTone;
}

function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}

export default function SwimmerAvatar({ name, tone }: Props) {
  const palette =
    tone === "warm"
      ? "bg-[color:var(--color-pending-soft)] text-[color:var(--color-pending-text)]"
      : "bg-[color:var(--color-pill-countdown-background)] text-[color:var(--color-pill-countdown-text)]";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-9 w-9 flex-none items-center justify-center rounded-button text-sm font-extrabold ${palette}`}
    >
      {initialOf(name)}
    </span>
  );
}
