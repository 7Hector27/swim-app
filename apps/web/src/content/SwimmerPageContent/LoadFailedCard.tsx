"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import styles from "./SwimmerPageContent.module.css";

interface LoadFailedCardProps {
  // What is missing, such as "Diego's times".
  what: string;
}

// Shown when a part of the page couldn't load, so it never looks like the
// swimmer has no data.
export default function LoadFailedCard({ what }: LoadFailedCardProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  return (
    <div
      role="alert"
      className={`${styles.rise} bg-surface-raised border border-border rounded-card p-6 tablet:p-8`}
    >
      <h2 className="m-0 font-heading text-2xl text-heading">We couldn&rsquo;t load {what}</h2>
      <p className="mt-3 text-text-secondary">Nothing is lost. Please try again.</p>
      <button
        type="button"
        disabled={isPending}
        onClick={() => startTransition(() => router.refresh())}
        className={`${styles.press} mt-5 inline-flex items-center justify-center h-11 px-6 rounded-full bg-button-primary-background text-button-primary-text text-sm font-bold`}
      >
        {isPending ? "Trying again…" : "Try again"}
      </button>
    </div>
  );
}
