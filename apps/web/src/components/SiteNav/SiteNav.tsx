"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useSession } from "@/components/Providers";
import LogoutButton from "@/components/LogoutButton";
import ProfileMenu from "@/components/ProfileMenu";
import ThemeLogo from "@/components/ThemeLogo";
import ThemeToggle from "@/components/ThemeToggle";

import { SITE_NAV_LINKS } from "./links";
import MobileMenu from "./MobileMenu";

const AUTH_BUTTON_CLASSES =
  "inline-flex items-center justify-center whitespace-nowrap rounded-button bg-accent-on-section text-medal-ink font-bold text-sm px-4 tablet:px-5 h-11 cursor-pointer transition-opacity duration-200 hover:opacity-90 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring";

export default function SiteNav() {
  const { isSignedIn, sessionState } = useSession();
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  // On /login, the right-side button links to /signup and vice versa so
  // the alternate auth action is one tap away. Every other signed-out
  // page (including /forgot-password) keeps the default "Log in" CTA.
  const onLoginPage = pathname === "/login";
  const signedOutHref = onLoginPage ? "/signup" : "/login";
  const signedOutLabel = onLoginPage ? "Create account" : "Log in";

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
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-[60] focus:inline-flex focus:h-12 focus:items-center focus:rounded-button focus:bg-button-primary-background focus:px-5 focus:text-sm focus:font-bold focus:text-button-primary-text"
      >
        Skip to content
      </a>
      <div ref={sentinelRef} aria-hidden="true" className="h-px" />
      <nav
        className={`sticky top-0 z-50 bg-section text-text-on-section border-b transition-colors duration-200 ${scrolled ? "border-divider-section" : "border-transparent"}`}
      >
        <div className="mx-auto max-w-content px-page flex items-center justify-between h-[var(--header-height)]">
          <Link
            href="/"
            aria-label="Axiom Aquatics home"
            className="inline-flex min-h-11 min-w-11 items-center"
          >
            <ThemeLogo variant="auto" onDark />
          </Link>

          <div className="flex items-center gap-2 tablet:gap-3">
            <div className="hidden items-center gap-3 tablet:flex">
              {SITE_NAV_LINKS.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={pathname === link.href ? "page" : undefined}
                  className="inline-flex h-11 min-w-11 items-center justify-center px-3 text-sm font-semibold text-text-secondary-on-section decoration-accent-on-section decoration-2 underline-offset-8 transition-colors duration-150 hover:text-text-on-section aria-[current=page]:text-text-on-section aria-[current=page]:underline"
                >
                  {link.label}
                </Link>
              ))}
            </div>
            <ThemeToggle />
            {isSignedIn || sessionState === "unavailable" ? (
              <ProfileMenu />
            ) : sessionState === "inactive" ? (
              <LogoutButton className={AUTH_BUTTON_CLASSES} />
            ) : (
              <Link
                href={signedOutHref}
                className={AUTH_BUTTON_CLASSES}
              >
                {signedOutLabel}
              </Link>
            )}
            <MobileMenu />
          </div>
        </div>
      </nav>
    </>
  );
}
