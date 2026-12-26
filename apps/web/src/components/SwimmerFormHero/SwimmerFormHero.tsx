import Link from "next/link";
import type { ReactNode } from "react";

import WaveDivider from "@/components/WaveDivider";

// Shared navy hero for the swimmer write pages. Edit renders an
// avatar tile with the swimmer's palette-coloured initial; Add renders
// a plus-icon tile. Each caller decides what sits inside the tile by
// passing a fully styled node — the hero itself only owns the layout
// (back link → tile + title + subtitle → wave) so the two pages share
// the exact same spacing and wave behaviour without a variant flag.

interface SwimmerFormHeroProps {
  backHref: string;
  backLabel: string;
  title: string;
  subtitle: string;
  // Fully styled 64x64 tile. The Edit page passes an avatar; Add passes
  // a plus-icon chip. Decorative; its aria-hidden state is the caller's
  // choice.
  tile: ReactNode;
}

export default function SwimmerFormHero({
  backHref,
  backLabel,
  title,
  subtitle,
  tile,
}: SwimmerFormHeroProps) {
  return (
    <>
      <section className="bg-section text-text-on-section">
        <div className="mx-auto max-w-content px-page pt-6 pb-8 tablet:pt-10 tablet:pb-10">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1 text-sm font-semibold text-text-secondary-on-section no-underline hover:text-text-on-section"
          >
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15 6l-6 6 6 6" />
            </svg>
            {backLabel}
          </Link>

          <div className="mt-6 flex items-center gap-4">
            {tile}
            <div className="min-w-0">
              <h1 className="m-0 font-heading text-4xl leading-tight">{title}</h1>
              <p className="mt-1 text-sm text-text-secondary-on-section">{subtitle}</p>
            </div>
          </div>
        </div>
      </section>
      <WaveDivider from="section" to="background" />
    </>
  );
}
