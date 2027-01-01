import Link from "next/link";

import WaveDivider from "@/components/WaveDivider";

import SinkingDigits from "./SinkingDigits";

interface NotFoundContentProps {
  // Sits beside "Back to home".
  secondLink: { label: string; href: string };
  // The leaderboard link hides while no board is public, as in the footer.
  hasAnyBoard: boolean;
}

const BUTTON_CLASSES =
  "inline-flex min-h-[52px] items-center justify-center rounded-button px-7 text-sm font-bold transition-[transform,opacity] duration-150 hover:opacity-90 active:scale-[0.97] motion-reduce:active:scale-100";

export default function NotFoundContent({ secondLink, hasAnyBoard }: NotFoundContentProps) {
  const popularPages = [
    { label: "Lessons", href: "/lessons" },
    { label: "Pricing", href: "/pricing" },
    { label: "FAQ", href: "/faq" },
    ...(hasAnyBoard ? [{ label: "Leaderboards", href: "/leaderboard" }] : []),
  ];

  return (
    <main id="main" className="flex flex-1 flex-col bg-background">
      <div className="bg-section text-text-on-section">
        <div className="mx-auto grid max-w-content items-center gap-8 px-page pt-10 pb-8 tablet:grid-cols-[5fr_6fr] tablet:gap-12 tablet:pt-16 tablet:pb-10 desktop:gap-20">
          <div className="mx-auto w-full max-w-md tablet:order-2 tablet:max-w-none">
            <SinkingDigits />
          </div>

          <div className="flex flex-col gap-4 text-center tablet:text-left">
            <p className="text-sm font-bold text-accent-on-section">Page not found</p>
            <h1 className="text-balance text-text-on-section">Lost in the deep end.</h1>
            <p className="mx-auto max-w-md text-text-secondary-on-section tablet:mx-0">
              This page moved or never existed. Here&apos;s how to get back on deck.
            </p>
            <div className="mt-2 flex flex-col gap-3 tablet:flex-row tablet:flex-wrap">
              <Link href="/" className={`${BUTTON_CLASSES} bg-text-on-section text-section`}>
                Back to home
              </Link>
              <Link
                href={secondLink.href}
                className={`${BUTTON_CLASSES} border border-divider-section text-text-on-section`}
              >
                {secondLink.label}
              </Link>
            </div>
            <nav
              aria-labelledby="popular-pages"
              className="mt-4 flex flex-wrap items-center justify-center gap-x-5 border-t border-divider-section pt-4 tablet:justify-start"
            >
              <p id="popular-pages" className="text-sm text-text-secondary-on-section">
                Popular pages
              </p>
              {popularPages.map((page) => (
                <Link
                  key={page.href}
                  href={page.href}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center text-sm font-bold text-accent-on-section transition-colors duration-150 hover:text-text-on-section"
                >
                  {page.label}
                </Link>
              ))}
            </nav>
          </div>
        </div>
      </div>
      <WaveDivider from="section" to="background" />
    </main>
  );
}
