import Link from "next/link";

import { siteLinks } from "@/lib/siteLinks";

interface BookLessonLinkProps {
  isAuthenticatedParent: boolean;
}

// The light booking button for the navy surfaces on the public pages.
export default function BookLessonLink({ isAuthenticatedParent }: BookLessonLinkProps) {
  const className =
    "inline-flex h-[52px] w-full flex-none items-center justify-center rounded-button bg-text-on-section px-7 font-bold text-section transition-[transform,opacity] duration-150 hover:opacity-90 active:scale-[0.97] motion-reduce:transform-none tablet:w-auto";

  if (isAuthenticatedParent) {
    return (
      <Link href="/dashboard/book" className={className}>
        Book a lesson
      </Link>
    );
  }
  return (
    <a
      href={siteLinks.booking ?? "/signup"}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      Book a lesson
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
