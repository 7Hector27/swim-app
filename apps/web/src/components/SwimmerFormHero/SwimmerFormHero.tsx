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
  // Optional small-caps label above the title (e.g. "YOUR HOUSEHOLD").
  eyebrow?: string;
  // Clamp the inner column to the same 720px rail the /household cards
  // use, so the hero's back link and title stack line up with the first
  // card. Default to the swim-form width (max-w-content = 1200).
  narrow?: boolean;
  // Optional block rendered alongside the title stack. On tablet/desktop
  // it sits to the right of the title block; on phone it drops under the
  // title. Used by /account/balance/history to surface the current
  // balance on the hero.
  rightSlot?: ReactNode;
}

export default function SwimmerFormHero({
  backHref,
  backLabel,
  title,
  subtitle,
  tile,
  eyebrow,
  narrow = false,
  rightSlot,
}: SwimmerFormHeroProps) {
  const widthClass = narrow ? "max-w-[720px]" : "max-w-content";
  return (
    <>
      <section className="bg-section text-text-on-section">
        <div className={`mx-auto ${widthClass} px-page pt-6 pb-8 tablet:pt-10 tablet:pb-10`}>
          <Link
            href={backHref}
            className="-my-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-text-secondary-on-section no-underline hover:text-text-on-section"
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

          <div
            className={
              rightSlot
                ? "mt-6 flex flex-col gap-4 tablet:flex-row tablet:items-end tablet:justify-between tablet:gap-6"
                : "mt-6 flex items-center gap-4"
            }
          >
            <div className="flex items-center gap-4 min-w-0">
              {tile}
              <div className="min-w-0 break-words">
                {eyebrow && (
                  <div className="text-xs font-extrabold tracking-[0.08em] text-accent-on-section">
                    {eyebrow}
                  </div>
                )}
                <h1 className="m-0 font-heading text-4xl leading-tight">{title}</h1>
                <p className="mt-1 text-sm text-text-secondary-on-section">{subtitle}</p>
              </div>
            </div>
            {rightSlot && <div className="tablet:text-right">{rightSlot}</div>}
          </div>
        </div>
      </section>
      <WaveDivider from="section" to="background" />
    </>
  );
}
