import { siteLinks } from "@/lib/siteLinks";

interface ContactBlockProps {
  // Short lead-in shown above the contact row, e.g. "Still have questions?
  // Contact Coach Jason." Omit on the site footer, which places the contact
  // row inline with other navigation columns and has no prompt.
  prompt?: string;
  // "on-section" pairs with the dark footer / dark FAQ section surface;
  // "on-background" (default) pairs with the page background.
  variant?: "on-section" | "on-background";
}

export default function ContactBlock({
  prompt,
  variant = "on-background",
}: ContactBlockProps) {
  const isOnSection = variant === "on-section";

  const promptClass = isOnSection
    ? "text-sm text-text-secondary-on-section leading-relaxed"
    : "text-sm text-text-secondary leading-relaxed";

  const pillClass = isOnSection
    ? "inline-flex items-center gap-2 h-10 px-4 rounded-button bg-white/10 text-text-on-section text-sm font-semibold hover:bg-white/20 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]"
    : "inline-flex items-center gap-2 h-10 px-4 rounded-button bg-surface-soft text-text border border-border text-sm font-semibold hover:border-text-secondary transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]";

  return (
    <div className="flex flex-col gap-3">
      {prompt && <p className={promptClass}>{prompt}</p>}
      <div className="flex flex-wrap gap-2">
        <a
          href={`mailto:${siteLinks.email}`}
          className={pillClass}
          aria-label={`Email Coach Jason at ${siteLinks.email}`}
        >
          <MailIcon />
          Email
        </a>
        <a
          href={`tel:${siteLinks.phone.tel}`}
          className={pillClass}
          aria-label={`Call Coach Jason at ${siteLinks.phone.display}`}
        >
          <PhoneIcon />
          {siteLinks.phone.display}
        </a>
        <a
          href={siteLinks.instagram.url}
          target="_blank"
          rel="noopener noreferrer"
          className={pillClass}
          aria-label={`Message Coach Jason on Instagram (${siteLinks.instagram.handle})`}
        >
          <InstagramIcon />
          Instagram
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </div>
    </div>
  );
}

function MailIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
      <polyline points="22,6 12,13 2,6" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M22 16.92V21a1 1 0 0 1-1.11 1A19.86 19.86 0 0 1 2 4.11 1 1 0 0 1 3 3h4.09a1 1 0 0 1 1 .75l1 4a1 1 0 0 1-.29 1L7 10.5a16 16 0 0 0 6.5 6.5l1.75-1.75a1 1 0 0 1 1-.29l4 1a1 1 0 0 1 .75 1Z" />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
    </svg>
  );
}
