"use client";

import { useState, useTransition } from "react";

import type { MissingPolicyAcceptancesResponse } from "@swim-app/shared";
import { isSafeReturnTo } from "@swim-app/shared";

import Button from "@/components/Button";
import { formatShortMonthDay } from "@/lib/shortDate";

import { acceptPoliciesAction } from "./actions";

type Missing = MissingPolicyAcceptancesResponse["missing"];

interface Props {
  missing: Missing;
  next: string;
  siteUrl: string;
}

// Short, human-safe label + link target for each policy slug. Any
// slug added to the backend enum shows up here too so the
// interstitial always has something to render.
const POLICY_LABELS: Record<string, { label: string; href: string }> = {
  terms: { label: "Terms of Service", href: "/terms" },
  privacy: { label: "Privacy Policy", href: "/privacy" },
  payments_refund: {
    label: "Payments & Refund Policy",
    href: "/refund-policy",
  },
};

export default function PolicyUpdatedContent({ missing, next, siteUrl }: Props) {
  const [checked, setChecked] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleAccept() {
    if (!checked || pending) return;
    setError(null);
    startTransition(async () => {
      const result = await acceptPoliciesAction();
      if (result.status === "ok") {
        const safeNext = isSafeReturnTo(next, siteUrl) ? next : "/dashboard";
        window.location.href = safeNext;
        return;
      }
      setError("We couldn't record your acceptance. Please try again.");
    });
  }

  return (
    <main id="main" className="flex-1 bg-background">
      <div className="mx-auto w-full max-w-[640px] px-4 py-10 tablet:py-16">
        <h1 className="font-heading text-3xl tablet:text-4xl leading-tight text-text mb-4">
          We&apos;ve updated our policies
        </h1>
        <p className="font-body text-base text-text-secondary mb-8">
          Please review and accept the following before continuing:
        </p>

        <ul className="flex flex-col gap-3 mb-8" data-testid="policy-updated-list">
          {missing.map((row) => {
            const meta = POLICY_LABELS[row.policySlug] ?? {
              label: row.policySlug,
              href: "#",
            };
            return (
              <li
                key={row.policySlug}
                className="rounded-card border border-border bg-background p-4"
                data-testid={`policy-updated-item-${row.policySlug}`}
              >
                <p className="font-body text-sm font-semibold text-text">
                  <a
                    href={meta.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center text-link underline hover:text-link-hover"
                  >
                    {meta.label}
                  </a>
                </p>
                <p className="font-body text-xs text-text-secondary mt-1">
                  Updated {formatShortMonthDay(row.currentVersion)}.{" "}
                  {row.lastAcceptedVersion
                    ? `You accepted the ${formatShortMonthDay(row.lastAcceptedVersion)} version.`
                    : "You haven't accepted this policy yet."}
                </p>
              </li>
            );
          })}
        </ul>

        <label className="flex min-h-11 items-center gap-3 mb-6 cursor-pointer">
          <input
            type="checkbox"
            checked={checked}
            onChange={(event) => setChecked(event.target.checked)}
            className="w-6 h-6 shrink-0 accent-button-primary-background"
            data-testid="policy-updated-checkbox"
          />
          <span className="font-body text-sm text-text">
            I&apos;ve read and agree to the updated{" "}
            {missing
              .map((row) => POLICY_LABELS[row.policySlug]?.label ?? row.policySlug)
              .join(", ")}
            .
          </span>
        </label>

        {error ? (
          <p role="alert" className="font-body text-sm text-danger mb-4">
            {error}
          </p>
        ) : null}

        <Button
          type="button"
          onClick={handleAccept}
          disabled={!checked || pending}
          className="w-full"
          data-testid="policy-updated-accept"
        >
          {pending ? "Saving\u2026" : "Accept and continue"}
        </Button>
        <Button href="/dashboard" variant="outline" className="mt-3 w-full">
          Not now
        </Button>
        <p className="mt-3 text-center font-body text-sm text-text-secondary">
          You can&apos;t book or pay until you accept.
        </p>
      </div>
    </main>
  );
}
