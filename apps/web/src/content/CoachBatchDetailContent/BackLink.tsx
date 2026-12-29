"use client";

import type { MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

// The slice of the Navigation API used here. Optional because older browsers
// don't have it; they get the plain Schedule link.
interface NavigationHistory {
  currentEntry: { index: number } | null;
  entries: () => { url: string | null }[];
}

const FALLBACK_PATH = "/coach/schedule";
const RETURN_PATHS = ["/coach/notifications", "/coach/schedule", "/dashboard"];

export default function BackLink() {
  const router = useRouter();

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    const opensElsewhere = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (opensElsewhere || !cameFromReturnPath()) return;
    event.preventDefault();
    router.back();
  }

  return (
    <Link
      href={FALLBACK_PATH}
      onClick={handleClick}
      className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-accent-on-section transition-opacity duration-150 hover:opacity-80"
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M10 12L6 8l4-4"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      Back
    </Link>
  );
}

function cameFromReturnPath(): boolean {
  const history = (window as unknown as { navigation?: NavigationHistory }).navigation;
  if (!history?.currentEntry) return false;
  const previousUrl = history.entries()[history.currentEntry.index - 1]?.url;
  return previousUrl ? RETURN_PATHS.includes(new URL(previousUrl).pathname) : false;
}
