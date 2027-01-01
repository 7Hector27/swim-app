import type { ReactNode } from "react";

import AuthHeroWater from "./AuthHeroWater";
import styles from "./AuthShell.module.css";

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

// Matches WaveDivider.MAIN_WAVE so the inline bottom wave reads as the
// same shape used elsewhere on the site.
const WAVE_FILL =
  "M0,28 C240,56 480,0 720,28 C960,56 1200,0 1440,28 L1440,56 L0,56 Z";
const WAVE_CREST =
  "M0,28 C240,56 480,0 720,28 C960,56 1200,0 1440,28";

export default function AuthShell({
  title,
  subtitle,
  cardSize,
  children,
  footer,
}: AuthShellProps) {
  return (
    <main id="main" className="flex-1 flex flex-col">
      <section
        className={`${styles["hero"]} bg-section text-text-on-section px-page`}
        data-testid="auth-shell-hero"
      >
        <AuthHeroWater />

        <div className={`${styles["heroContent"]} mx-auto max-w-content`}>
          <h1 className={styles["title"]}>{title}</h1>
          <p className={`${styles["subtitle"]} text-text-secondary-on-section`}>
            {subtitle}
          </p>
        </div>

        <svg
          aria-hidden="true"
          viewBox="0 0 1440 56"
          preserveAspectRatio="none"
          className={styles["heroBottomWave"]}
        >
          <path d={WAVE_FILL} fill="var(--color-background)" />
          <path
            d={WAVE_CREST}
            fill="none"
            stroke="var(--color-accent-on-section)"
            strokeOpacity="0.28"
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
          <path
            className={styles["crestLight"]}
            pathLength="1000"
            d={WAVE_CREST}
            fill="none"
            stroke="var(--color-accent-on-section)"
            strokeWidth="2.5"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </section>

      {/* The splash ring grows wider than a phone, so clip it at the page edge. */}
      <div className="px-page pb-16 overflow-x-clip">
        <div className={`relative z-[2] w-full ${CARD_MAX_WIDTH[cardSize]} mx-auto`}>
          <span aria-hidden="true" className={styles["cardRing"]} />
        </div>
        <div
          className={`${styles["card"]} relative z-[2] w-full ${CARD_MAX_WIDTH[cardSize]} -mt-12 tablet:-mt-16 desktop:-mt-24 mx-auto bg-surface-raised border border-border rounded-[22px] p-6 tablet:p-8 flex flex-col gap-[18px]`}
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
