import type { ReactNode } from "react";

import WaveDivider from "@/components/WaveDivider";

interface PageHeroProps {
  title: string;
  description: string;
  // Buttons or links under the description.
  children?: ReactNode;
  // Box beside the text, or under it on phones.
  aside?: ReactNode;
}

// Navy top section of the public pages. It sits flush under the header.
export default function PageHero({ title, description, children, aside }: PageHeroProps) {
  return (
    <>
      <section className="bg-section text-text-on-section [--color-focus-ring:var(--color-accent-on-section)]">
        <div
          className={`mx-auto grid max-w-content items-center gap-8 px-page pt-8 pb-4 tablet:pt-14 desktop:gap-14 ${
            aside ? "tablet:grid-cols-[1fr_340px] desktop:grid-cols-[1fr_420px]" : ""
          }`}
        >
          <div className="min-w-0">
            <h1 className="text-text-on-section">{title}</h1>
            <p className="mt-4 max-w-[520px] leading-relaxed text-text-secondary-on-section">
              {description}
            </p>
            {children}
          </div>
          {aside}
        </div>
      </section>
      <WaveDivider from="section" to="background" />
    </>
  );
}
