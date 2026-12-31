"use client";

import { useEffect, useRef, useState } from "react";

import { siteLinks } from "@/lib/siteLinks";

interface ContactBlockProps {
  // Short lead-in shown above the pill row, e.g. "Still have questions?
  // Contact me." Omit on the site footer, which stacks the pills inline
  // with the other navigation columns and has no prompt.
  prompt?: string;
  // Set when the block sits on a navy section, so the prompt uses the
  // on-section text color instead of the page one.
  onDark?: boolean;
}

export default function ContactBlock({ prompt, onDark = false }: ContactBlockProps) {
  const [copied, setCopied] = useState(false);
  const emailRef = useRef<HTMLSpanElement | null>(null);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    };
  }, []);

  const selectEmailText = () => {
    const node = emailRef.current;
    const selection = typeof window !== "undefined" ? window.getSelection() : null;
    if (!node || !selection) return;
    selection.removeAllRanges();
    const range = document.createRange();
    range.selectNodeContents(node);
    selection.addRange(range);
  };

  const handleCopy = async () => {
    const writer = navigator.clipboard?.writeText?.bind(navigator.clipboard);
    if (!writer) {
      selectEmailText();
      return;
    }
    try {
      await writer(siteLinks.email);
      setCopied(true);
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      selectEmailText();
    }
  };

  // Pills use the dark card palette in both themes so the row reads the
  // same under the FAQ, footer, pricing, booking, and account surfaces.
  // bg-card is dark in both themes, so text-text-on-section is required
  // for the darkSectionContrast guard and gives white text on dark navy
  // (~16:1 ratio on light pages, ~11:1 on dark pages).
  const pillClass =
    "inline-flex items-center gap-2 min-h-11 py-1.5 px-4 rounded-full border border-divider-section bg-card text-text-on-section text-sm font-semibold transition-colors duration-150 hover:border-accent-on-section focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]";

  const iconColor = "text-accent-on-section";

  return (
    <div className="flex flex-col gap-3">
      {prompt && (
        <p
          className={`text-sm leading-relaxed ${onDark ? "text-text-secondary-on-section" : "text-text-secondary"}`}
        >
          {prompt}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleCopy}
          aria-label={`${siteLinks.email}, copy Coach Jason's email address`}
          className={`${pillClass} max-w-full cursor-pointer`}
        >
          <MailIcon className={iconColor} />
          <span
            ref={emailRef}
            className="[overflow-wrap:anywhere] text-left"
          >
            {siteLinks.email}
          </span>
          <span
            aria-hidden="true"
            className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-accent-on-section/20 text-accent-on-section shrink-0"
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </span>
        </button>

        <a
          href={`tel:${siteLinks.phone.tel}`}
          aria-label={`${siteLinks.phone.display}, call Coach Jason`}
          className={pillClass}
        >
          <PhoneIcon className={iconColor} />
          {siteLinks.phone.display}
        </a>

        <a
          href={siteLinks.instagram.url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Instagram, message Coach Jason (opens in a new tab)"
          className={pillClass}
        >
          <InstagramIcon className={iconColor} />
          Instagram
        </a>
      </div>

      <span role="status" aria-live="polite" className="sr-only">
        {copied ? "Email address copied to clipboard" : ""}
      </span>
    </div>
  );
}

interface IconProps {
  className?: string;
}

function MailIcon({ className }: IconProps) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" />
    </svg>
  );
}

function PhoneIcon({ className }: IconProps) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z" />
    </svg>
  );
}

function InstagramIcon({ className }: IconProps) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      data-testid="copied-icon"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 13l4 4L19 7" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V5a2 2 0 012-2h10" />
    </svg>
  );
}
