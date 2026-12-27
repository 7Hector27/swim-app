import type { ReactNode } from "react";

import WaveDivider from "@/components/WaveDivider";

interface AuthShellProps {
  title: string;
  subtitle: string;
  cardSize: "sm" | "md";
  children: ReactNode;
  footer?: ReactNode;
}

const CARD_MAX_WIDTH: Record<AuthShellProps["cardSize"], string> = {
  sm: "max-w-[440px]",
  md: "max-w-[560px]",
};

export default function AuthShell({
  title,
  subtitle,
  cardSize,
  children,
  footer,
}: AuthShellProps) {
  return (
    <main id="main" className="flex-1 flex flex-col">
      <section className="relative overflow-hidden bg-section text-text-on-section pt-7 pb-14 tablet:pt-10 tablet:pb-16 desktop:pt-12 desktop:pb-20 px-page text-center">
        <svg
          aria-hidden="true"
          viewBox="0 0 400 120"
          preserveAspectRatio="none"
          className="absolute inset-x-0 top-[30%] w-full h-[90px] opacity-[0.12] text-accent-on-section"
        >
          <path
            d="M0 20 Q50 0 100 20 T200 20 T300 20 T400 20"
            stroke="currentColor"
            strokeWidth="1.5"
            fill="none"
          />
          <path
            d="M0 50 Q50 30 100 50 T200 50 T300 50 T400 50"
            stroke="currentColor"
            strokeWidth="1.5"
            fill="none"
          />
          <path
            d="M0 80 Q50 60 100 80 T200 80 T300 80 T400 80"
            stroke="currentColor"
            strokeWidth="1.5"
            fill="none"
          />
        </svg>

        <div className="relative mx-auto max-w-content">
          <h1 className="m-0 text-3xl tablet:text-4xl">{title}</h1>
          <p className="mt-2 text-base tablet:text-lg text-text-secondary-on-section">
            {subtitle}
          </p>
        </div>
      </section>

      <WaveDivider from="section" to="background" />

      <div className="px-page pb-16">
        <div
          className={`relative z-[2] w-full ${CARD_MAX_WIDTH[cardSize]} -mt-12 tablet:-mt-16 desktop:-mt-24 mx-auto bg-surface-raised border border-border rounded-[22px] p-6 tablet:p-8 flex flex-col gap-[18px]`}
        >
          {children}
        </div>

        {footer && (
          <div
            className={`w-full ${CARD_MAX_WIDTH[cardSize]} mx-auto mt-6 text-center text-sm text-text-secondary`}
          >
            {footer}
          </div>
        )}
      </div>
    </main>
  );
}
