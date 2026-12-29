import type { ReactNode } from "react";

import WaveDivider from "@/components/WaveDivider";

interface Props {
  backLink?: ReactNode;
  eyebrow?: string;
  title: string;
  meta?: ReactNode;
  action?: ReactNode;
  rightSlot?: ReactNode;
}

// Shared navy hero used by every coach page. The section sits on
// --color-section, carries an optional back link, an uppercase eyebrow, a
// Fraunces title, an optional meta line underneath, an optional action
// slot aligned to the bottom of the left column, and an optional right-side card slot
// (sized by the caller). A WaveDivider at the bottom carries the curve
// into the page --color-background. Two faint accent lines ride behind
// the content for the water aesthetic.
export default function CoachPageHeader({
  backLink,
  eyebrow,
  title,
  meta,
  action,
  rightSlot,
}: Props) {
  return (
    <>
      <section className="relative overflow-hidden bg-section text-text-on-section">
        {/* Decorative water lines — pushed behind content and hidden
            from assistive tech. Opacity 10% keeps them quiet. */}
        <svg
          aria-hidden="true"
          viewBox="0 0 400 120"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 top-[28%] h-[110px] w-full opacity-10"
        >
          <path
            d="M0 20 Q50 0 100 20 T200 20 T300 20 T400 20"
            stroke="var(--color-accent-on-section)"
            strokeWidth="1.5"
            fill="none"
          />
          <path
            d="M0 55 Q50 35 100 55 T200 55 T300 55 T400 55"
            stroke="var(--color-accent-on-section)"
            strokeWidth="1.5"
            fill="none"
          />
        </svg>

        <div className="relative mx-auto max-w-content px-page pt-6 pb-10 tablet:pt-10 tablet:pb-14 desktop:pt-11 desktop:pb-16">
          {backLink !== undefined && <div className="-mt-3 mb-1">{backLink}</div>}
          <div className="flex flex-col gap-5 tablet:flex-row tablet:items-end tablet:justify-between tablet:gap-8">
            <div className="min-w-0 flex-1">
              {eyebrow !== undefined && (
                <p className="text-xs font-extrabold uppercase tracking-[0.1em] text-accent-on-section">
                  {eyebrow}
                </p>
              )}
              <h1 className="mt-2 text-[2.125rem] leading-[1.05] tablet:text-5xl desktop:text-[3.5rem]">
                {title}
              </h1>
              {meta !== undefined && (
                <div className="mt-2.5 text-base text-text-secondary-on-section tablet:text-[17px]">
                  {meta}
                </div>
              )}
              {action !== undefined && <div className="mt-5">{action}</div>}
            </div>

            {rightSlot !== undefined && (
              <div className="w-full tablet:w-auto tablet:max-w-[360px] tablet:flex-shrink-0">
                {rightSlot}
              </div>
            )}
          </div>
        </div>
      </section>
      <WaveDivider from="section" to="background" />
    </>
  );
}
