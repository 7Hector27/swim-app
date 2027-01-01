"use client";

import { useEffect, useState } from "react";

import Button from "@/components/Button";
import { reloadPage } from "@/lib/reloadPage";

interface ErrorScreenProps {
  detail: string;
}

const TITLE = "Something went wrong · Axiom Aquatics";

// "Try again" reloads the page. Next.js's own reset only redraws the failed
// answer the page already has, so it never recovers from a server problem.
export default function ErrorScreen({ detail }: ErrorScreenProps) {
  const [isReloading, setIsReloading] = useState(false);

  // An error page can't set its title the usual way, so the failed page's
  // title would stay in the browser tab.
  useEffect(() => {
    document.title = TITLE;
  }, []);

  function handleRetry() {
    setIsReloading(true);
    reloadPage();
  }

  return (
    <main
      id="main"
      className="flex flex-col items-center justify-center flex-1 px-page py-16 gap-5 text-center"
    >
      <p className="text-eyebrow uppercase tracking-wide text-text-secondary">
        Something went wrong
      </p>
      <h1 className="font-heading text-3xl tablet:text-4xl text-heading">
        We couldn&apos;t load this page
      </h1>
      <p className="text-text-secondary max-w-md">{detail}</p>
      <Button onClick={handleRetry} disabled={isReloading}>
        {isReloading ? "Loading…" : "Try again"}
      </Button>
    </main>
  );
}
