import type { HTMLAttributes, ReactNode } from "react";

import styles from "./NextLessonHero.module.css";

interface Props extends Omit<HTMLAttributes<HTMLElement>, "children" | "className"> {
  children: ReactNode;
  // Extra classes merged onto the outer <section>. Use this for page-
  // specific focus rings or margin, not for altering the shell colors.
  className?: string;
}

// Shared next-lesson hero shell. Owns the dark gradient card, ambient
// motion layers (glow, four out-of-sync bubbles, two offset waves), the
// one-shot fade-in, and the dark-mode 1px edge. Pages supply their own
// content as children; content is rendered inside a `relative` wrapper
// so it stacks above the decorative layers and stays clickable.
//
// Layout and palette match docs/mocks/dashboard/dashboard-{phone,
// tablet,desktop}{,-dark}.html. See the `nl-` prefixed classes in those
// mocks. Both /dashboard and /lessons compose this shell so the card
// can't drift apart between pages.
export default function NextLessonHero({ children, className, ...rest }: Props) {
  const outerClasses = [
    styles.card,
    "relative overflow-hidden rounded-[24px] text-white p-5 min-[1024px]:p-7",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section {...rest} className={outerClasses}>
      {/* Ambient layers — all aria-hidden, pointer-events-none, in DOM
          before the content so they stack behind. */}
      <span
        aria-hidden="true"
        className={`${styles.glow} pointer-events-none absolute inset-[-30%]`}
      />
      <span
        aria-hidden="true"
        className={`${styles.bubble} pointer-events-none absolute rounded-full border-2
          right-6 top-[22px] w-[18px] h-[18px] border-[rgba(255,255,255,0.24)]
          min-[1024px]:right-[250px] min-[1024px]:top-6 min-[1024px]:w-4 min-[1024px]:h-4 min-[1024px]:border-[rgba(255,255,255,0.22)]`}
        style={{ animationDuration: "7s", animationDelay: "-1.5s" }}
      />
      <span
        aria-hidden="true"
        className={`${styles.bubble} pointer-events-none absolute rounded-full border-2
          right-[54px] top-[52px] w-2.5 h-2.5 border-[rgba(255,255,255,0.2)]
          min-[1024px]:right-[276px] min-[1024px]:w-[9px] min-[1024px]:h-[9px] min-[1024px]:border-[rgba(255,255,255,0.18)]`}
        style={{ animationDuration: "8.5s", animationDelay: "-4s" }}
      />
      <span
        aria-hidden="true"
        className={`${styles.bubble} pointer-events-none absolute rounded-full border-2
          right-5 top-[74px] w-[7px] h-[7px] border-[rgba(255,255,255,0.18)]
          min-[1024px]:right-[232px] min-[1024px]:top-[78px] min-[1024px]:border-[rgba(255,255,255,0.16)]`}
        style={{ animationDuration: "6.5s", animationDelay: "-2.8s" }}
      />
      <span
        aria-hidden="true"
        className={`${styles.bubble} pointer-events-none absolute rounded-full border-2
          right-[84px] top-9 w-1.5 h-1.5 border-[rgba(255,255,255,0.16)]
          min-[1024px]:right-[300px] min-[1024px]:top-[30px] min-[1024px]:border-[rgba(255,255,255,0.15)]`}
        style={{ animationDuration: "9s", animationDelay: "-6s" }}
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 780 60"
        preserveAspectRatio="none"
        className={`${styles.waveBack} pointer-events-none absolute left-0 bottom-0 w-[200%] h-[48px]`}
      >
        <path
          d="M0 36 Q 48.75 24 97.5 36 T 195 36 T 292.5 36 T 390 36 T 487.5 36 T 585 36 T 682.5 36 T 780 36 L780 60 L0 60 Z"
          fill="rgba(255,255,255,.035)"
        />
      </svg>
      <svg
        aria-hidden="true"
        viewBox="0 0 780 60"
        preserveAspectRatio="none"
        className={`${styles.waveFront} pointer-events-none absolute left-0 bottom-0 w-[200%] h-[60px]`}
      >
        <path
          d="M0 30 Q 48.75 10 97.5 30 T 195 30 T 292.5 30 T 390 30 T 487.5 30 T 585 30 T 682.5 30 T 780 30 L780 60 L0 60 Z"
          fill="rgba(255,255,255,.05)"
        />
      </svg>

      {children}
    </section>
  );
}
