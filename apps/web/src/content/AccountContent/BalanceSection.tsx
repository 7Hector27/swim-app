import Link from "next/link";

interface BalanceSectionProps {
  balanceCents: number | null;
}

export default function BalanceSection({ balanceCents }: BalanceSectionProps) {
  const headingId = "account-balance-heading";
  const amount = balanceCents === null ? null : formatWholeDollars(balanceCents);

  return (
    <section
      id="balance"
      aria-labelledby={headingId}
      className="flex flex-col gap-5 rounded-card border border-border p-6 scroll-mt-32 desktop:scroll-mt-[calc(var(--header-height)+1rem)]"
    >
      <div className="flex items-start gap-3.5">
        <span
          aria-hidden="true"
          className="w-10 h-10 rounded-[12px] bg-surface-soft text-heading grid place-items-center shrink-0"
        >
          <WalletIcon />
        </span>
        <div className="flex-1 min-w-0">
          <h2
            id={headingId}
            className="font-heading text-2xl text-heading"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            Balance
          </h2>
          <p className="text-text-secondary leading-relaxed mt-1">
            {amount === null
              ? "Lesson credit. Credit never expires."
              : `${amount} of lesson credit. Credit never expires.`}
          </p>
        </div>
      </div>

      <div className="flex justify-end">
        <Link
          href="/account/balance"
          className="inline-flex items-center justify-center gap-2 rounded-button border-2 border-button-outline text-button-outline font-bold text-sm min-h-13 px-6 transition-[transform,opacity] duration-150 motion-reduce:transition-opacity active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]"
        >
          Add credit or buy a package
          <ArrowIcon />
        </Link>
      </div>
    </section>
  );
}

function formatWholeDollars(cents: number): string {
  return `$${Math.round(cents / 100).toLocaleString("en-US")}`;
}

function WalletIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10h18M16 14.5h2" />
    </svg>
  );
}

function ArrowIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
