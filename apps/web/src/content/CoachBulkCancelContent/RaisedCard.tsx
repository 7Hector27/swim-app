import type { ReactNode } from "react";

interface Props {
  title: string;
  children: ReactNode;
}

// Raised coach card: white with a hairline border in light mode, lifted navy
// with a brighter top edge in dark mode. The heading labels the region.
export default function RaisedCard({ title, children }: Props) {
  return (
    <section
      aria-label={title}
      className="rounded-card border border-card-raised-border border-t-card-raised-top-edge bg-card-raised-bg text-text p-[18px] tablet:p-6"
    >
      <h2 className="text-[1.375rem] text-heading">{title}</h2>
      {children}
    </section>
  );
}
