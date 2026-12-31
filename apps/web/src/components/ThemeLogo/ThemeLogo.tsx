import Image from "next/image";

import styles from "./ThemeLogo.module.css";

interface ThemeLogoProps {
  /** "lockup" shows the full wordmark (default). "emblem" shows the square mark only.
   *  "auto" shows the emblem on narrow screens and the lockup from `lockupFrom` up. */
  variant?: "lockup" | "emblem" | "auto";
  /** Breakpoint where "auto" switches from the emblem to the lockup. Crowded
   *  headers pass "desktop". */
  lockupFrom?: "tablet" | "desktop";
  /** Force the high-contrast-on-dark version regardless of theme.
   *  Use this whenever the logo sits on a dark background (nav, footer, dark sections). */
  onDark?: boolean;
  alt?: string;
  className?: string;
  width?: number;
  height?: number;
}

export default function ThemeLogo({
  variant = "lockup",
  lockupFrom = "tablet",
  onDark = false,
  alt = "Axiom Aquatics",
  className,
  width,
  height,
}: ThemeLogoProps) {
  if (variant === "emblem") {
    return (
      <Image
        src="/logos/axiom-aquatics-emblem.webp"
        alt={alt}
        width={width ?? 40}
        height={height ?? 40}
        className={`h-auto ${className ?? ""}`.trim()}
      />
    );
  }

  if (variant === "auto") {
    const fromDesktop = lockupFrom === "desktop";
    const emblemClass = fromDesktop ? "desktop:hidden" : "tablet:hidden";
    const lockupClass = fromDesktop ? "hidden desktop:block" : "hidden tablet:block";
    const lockupWrapClass = fromDesktop ? "hidden desktop:contents" : "hidden tablet:contents";
    // max-w-none: images default to max-width 100%, which lets a crowded
    // header squeeze the logo down to nothing.
    return (
      <span className={`inline-flex shrink-0 ${className ?? ""}`}>
        {/* Emblem on narrow screens, works on both light and dark */}
        <Image
          src="/logos/axiom-aquatics-emblem.webp"
          alt={alt}
          width={40}
          height={35}
          priority
          className={`h-auto max-w-none ${emblemClass}`}
        />
        {/* Lockup from the chosen breakpoint up */}
        {onDark ? (
          <Image
            src="/logos/axiom-aquatics-lockup-dark.webp"
            alt=""
            aria-hidden
            width={width ?? 140}
            height={height ?? 32}
            loading="eager"
            className={`h-auto max-w-none ${lockupClass}`}
          />
        ) : (
          <span className={lockupWrapClass}>
            <Image
              src="/logos/axiom-aquatics-lockup.webp"
              alt=""
              aria-hidden
              width={width ?? 140}
              height={height ?? 40}
              className={`h-auto max-w-none ${styles.light}`}
            />
            <Image
              src="/logos/axiom-aquatics-lockup-dark.webp"
              alt=""
              aria-hidden
              width={width ?? 140}
              height={height ?? 40}
              className={`h-auto max-w-none ${styles.dark}`}
            />
          </span>
        )}
      </span>
    );
  }

  // Default: lockup
  if (onDark) {
    return (
      <Image
        src="/logos/axiom-aquatics-lockup-dark.webp"
        alt={alt}
        width={width ?? 140}
        height={height ?? 40}
        className={`h-auto ${className ?? ""}`.trim()}
      />
    );
  }

  return (
    <span className={`inline-flex ${className ?? ""}`}>
      <Image
        src="/logos/axiom-aquatics-lockup.webp"
        alt={alt}
        width={width ?? 140}
        height={height ?? 40}
        className={`h-auto ${styles.light}`}
      />
      <Image
        src="/logos/axiom-aquatics-lockup-dark.webp"
        alt=""
        aria-hidden
        width={width ?? 140}
        height={height ?? 40}
        className={`h-auto ${styles.dark}`}
      />
    </span>
  );
}
