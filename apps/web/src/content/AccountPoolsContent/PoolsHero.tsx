import SwimmerFormHero from "@/components/SwimmerFormHero";

export default function PoolsHero() {
  return (
    <SwimmerFormHero
      backHref="/account"
      backLabel="Account"
      narrow
      title="Home pools"
      subtitle="Pools at your place where Coach Jason can teach."
      tile={
        <div
          aria-hidden="true"
          className="flex-shrink-0 flex items-center justify-center w-16 h-16 rounded-[18px] bg-card text-accent-on-section"
        >
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2 18c2 0 2-1.5 4-1.5S8 18 10 18s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5" />
            <path d="M2 13c2 0 2-1.5 4-1.5S8 13 10 13s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5" />
            <path d="M8 11V5a2 2 0 0 1 4 0M16 11V5a2 2 0 0 0-4 0" />
          </svg>
        </div>
      }
    />
  );
}
