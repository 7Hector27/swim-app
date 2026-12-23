import Link from "next/link";

import WaveDivider from "@/components/WaveDivider";

import styles from "./AccountContent.module.css";

export interface AccountHeroStat {
  label: string;
  value: string;
  valueSize?: "lg" | "sm";
  href: string;
}

interface AccountHeroProps {
  fullName: string;
  email: string;
  stats: AccountHeroStat[];
}

export default function AccountHero({ fullName, email, stats }: AccountHeroProps) {
  const initials = computeInitials(fullName, email);

  return (
    <>
      <section className="bg-section text-text-on-section">
        <div className="mx-auto max-w-content px-page pt-10 tablet:pt-14 pb-9 tablet:pb-10 flex flex-col gap-6">
          <h1 className="text-text-on-section">Account</h1>

          <div className="flex flex-wrap items-center gap-4 tablet:gap-5">
            <div
              aria-hidden="true"
              className="w-16 h-16 rounded-full border-2 border-accent-on-section grid place-items-center font-heading text-2xl text-text-on-section shrink-0"
            >
              {initials}
            </div>
            <div className="min-w-0">
              <p className="font-bold text-text-on-section text-lg truncate">{fullName}</p>
              <p className="text-text-secondary-on-section text-sm truncate">{email}</p>
            </div>

            {stats.length > 0 && (
              <ul
                role="list"
                className="flex flex-wrap gap-2 tablet:gap-2.5 w-full tablet:w-auto tablet:ml-auto"
              >
                {stats.map((stat) => (
                  <li key={stat.label} className="min-w-[128px] flex-1 tablet:flex-initial">
                    <Link
                      href={stat.href}
                      aria-label={`${stat.label}: ${stat.value}`}
                      className={`${styles.statTile} block rounded-card border border-divider-section px-4 py-3 text-text-on-section focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]`}
                    >
                      <span className="block text-xs font-semibold uppercase tracking-wider text-text-secondary-on-section">
                        {stat.label}
                      </span>
                      <span
                        className={
                          stat.valueSize === "sm"
                            ? "block mt-1.5 text-base font-bold text-text-on-section tabular-nums"
                            : "block mt-1 font-heading text-2xl text-text-on-section tabular-nums"
                        }
                      >
                        {stat.value}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
      <WaveDivider from="section" to="background" />
    </>
  );
}

function computeInitials(fullName: string, email: string): string {
  const source = fullName.trim() || email.split("@")[0] || "";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) {
    const first = parts[0] ?? "";
    return first.slice(0, 2).toUpperCase();
  }
  const first = (parts[0]?.[0] ?? "").toUpperCase();
  const last = (parts[parts.length - 1]?.[0] ?? "").toUpperCase();
  return `${first}${last}`;
}
