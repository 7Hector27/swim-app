import SwimmerFormHero from "@/components/SwimmerFormHero";

interface Props {
  householdName: string;
  memberCount: number;
  swimmerCount: number;
}

export default function HouseholdHero({ householdName, memberCount, swimmerCount }: Props) {
  const memberLabel = memberCount === 1 ? "1 member" : `${memberCount} members`;
  const swimmerLabel = swimmerCount === 1 ? "1 swimmer" : `${swimmerCount} swimmers`;

  return (
    <SwimmerFormHero
      backHref="/dashboard"
      backLabel="Dashboard"
      eyebrow="YOUR HOUSEHOLD"
      narrow
      title={householdName}
      subtitle={`${memberLabel} \u00B7 ${swimmerLabel}`}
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
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 11l9-7 9 7" />
            <path d="M5 10v10h14V10" />
            <path d="M10 20v-6h4v6" />
          </svg>
        </div>
      }
    />
  );
}
