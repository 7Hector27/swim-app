"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useSession } from "@/components/Providers";
import ProfileMenu from "@/components/ProfileMenu";
import ThemeLogo from "@/components/ThemeLogo";
import ThemeToggle from "@/components/ThemeToggle";

export default function SiteNav() {
  const { isSignedIn } = useSession();
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // On /login, the right-side button links to /signup and vice versa so
  // the alternate auth action is one tap away. Every other signed-out
  // page keeps the default "Log in" CTA.
  const onLoginPage = pathname === "/login";
  const onAuthPage = onLoginPage || pathname === "/signup";
  const signedOutHref = onLoginPage ? "/signup" : "/login";
  const signedOutLabel = onLoginPage ? "Create account" : "Log in";
  // On the auth pages the primary CTA lives inside the card ("Sign in" /
  // "Create account"), so the nav's alternate-action button steps down
  // to an outline treatment so it doesn't compete.
  const signedOutButtonClasses = onAuthPage
    ? "inline-flex items-center justify-center rounded-button border border-divider-section text-text-on-section font-bold text-sm px-5 h-11 transition-colors duration-150 hover:bg-section-item-hover active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
    : "inline-flex items-center justify-center rounded-button bg-accent-on-section text-on-accent font-bold text-sm px-5 h-11 transition-opacity duration-200 hover:opacity-90 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring";

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setScrolled(entry !== undefined && !entry.isIntersecting);
      },
      { threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div ref={sentinelRef} aria-hidden="true" className="h-px" />
      <nav
        className={`sticky top-0 z-50 bg-section text-text-on-section border-b transition-colors duration-200 ${scrolled ? "border-divider-section" : "border-transparent"}`}
      >
        <div className="mx-auto max-w-content px-page flex items-center justify-between h-[var(--header-height)]">
          <Link href="/" aria-label="Axiom Aquatics home">
            <ThemeLogo variant="auto" onDark />
          </Link>

          <div className="flex items-center gap-3">
            <Link
              href="/pricing"
              className="inline-flex items-center h-11 px-2 tablet:px-3 text-sm font-semibold text-text-secondary-on-section hover:text-text-on-section transition-colors duration-150"
            >
              Pricing
            </Link>
            <Link
              href="/faq"
              className="inline-flex items-center h-11 px-2 tablet:px-3 text-sm font-semibold text-text-secondary-on-section hover:text-text-on-section transition-colors duration-150"
            >
              FAQ
            </Link>
            <ThemeToggle />
            {isSignedIn ? (
              <ProfileMenu />
            ) : (
              <Link href={signedOutHref} className={signedOutButtonClasses}>
                {signedOutLabel}
              </Link>
            )}
          </div>
        </div>
      </nav>
    </>
  );
}
