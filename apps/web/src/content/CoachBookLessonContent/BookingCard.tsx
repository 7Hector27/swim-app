import type { ReactNode } from "react";

interface Props {
  children: ReactNode;
  // Points at the card's heading.
  labelledBy: string;
  className?: string;
}

// Raised card used by every step. Padding stays at 20px on phone because the
// day strip runs off the card's right edge by exactly that much.
export default function BookingCard({ children, labelledBy, className = "" }: Props) {
  return (
    <section
      aria-labelledby={labelledBy}
      className={`rounded-card border border-card-raised-border bg-card-raised-bg p-5 dark:border-t-[color:var(--color-card-raised-top-edge)] tablet:p-6 ${className}`}
    >
      {children}
    </section>
  );
}
