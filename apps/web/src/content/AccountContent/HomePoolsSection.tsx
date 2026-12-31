import Link from "next/link";
import type { LessonLocation } from "@swim-app/shared";

import { HOME_POOL_STATUS_LABELS, sortHomePools } from "@/lib/homePools";

interface HomePoolsSectionProps {
  // Full lesson locations for this household. The section filters to
  // home pools (isHomePool + isActive), lists the default first,
  // and shows a status tag per row. Null when the backing fetch failed.
  pools: LessonLocation[] | null;
}

export default function HomePoolsSection({ pools }: HomePoolsSectionProps) {
  const headingId = "account-pools-heading";
  const homePools = sortHomePools(
    (pools ?? []).filter((pool) => pool.isHomePool && pool.isActive),
  );

  return (
    <section
      id="pools"
      aria-labelledby={headingId}
      className="flex flex-col gap-5 rounded-card border border-border p-6 scroll-mt-32 desktop:scroll-mt-[calc(var(--header-height)+1rem)]"
    >
      <div className="flex items-start gap-3.5">
        <span
          aria-hidden="true"
          className="w-10 h-10 rounded-[12px] bg-surface-soft text-heading grid place-items-center shrink-0"
        >
          <HomeIcon />
        </span>
        <div className="flex-1 min-w-0">
          <h2
            id={headingId}
            className="font-heading text-2xl text-heading"
            style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
          >
            Home pools
          </h2>
          <p className="text-text-secondary leading-relaxed mt-1">
            Have a pool at home? Add it and Coach Jason can teach there once he
            approves it.
          </p>
        </div>
      </div>

      {homePools.length > 0 && (
        <ul role="list" className="flex flex-col gap-2">
          {homePools.map((pool) => (
            <li
              key={pool.id}
              className="flex items-center justify-between gap-3 rounded-[12px] border border-border px-3.5 py-3"
            >
              <div className="min-w-0">
                <p className="text-text font-semibold truncate">{pool.name}</p>
                <p className="text-text-secondary text-xs truncate">
                  {formatAddress(pool)}
                </p>
              </div>
              <StatusTag status={pool.approvalStatus} />
            </li>
          ))}
        </ul>
      )}

      <div className="flex justify-end">
        <Link
          href="/account/pools"
          className="inline-flex items-center justify-center gap-2 rounded-button border-2 border-button-outline text-button-outline font-bold text-sm min-h-13 px-6 transition-[transform,opacity] duration-150 motion-reduce:transition-opacity active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]"
        >
          Manage home pools
          <ArrowIcon />
        </Link>
      </div>
    </section>
  );
}

function formatAddress(pool: LessonLocation): string {
  return [pool.address, pool.city].filter((part) => part && part.length > 0).join(", ");
}

function StatusTag({ status }: { status: LessonLocation["approvalStatus"] }) {
  if (status === "approved") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-button border border-border text-text whitespace-nowrap">
        <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-success" />
        {HOME_POOL_STATUS_LABELS.approved}
      </span>
    );
  }
  if (status === "pending") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-button border border-border text-text-secondary whitespace-nowrap">
        {HOME_POOL_STATUS_LABELS.pending}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-button border border-danger text-danger whitespace-nowrap">
      {HOME_POOL_STATUS_LABELS.rejected}
    </span>
  );
}

function HomeIcon() {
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
      <path d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9z" />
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
