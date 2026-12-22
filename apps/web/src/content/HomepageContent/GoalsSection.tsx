import type { ReactElement } from "react";

import ScrollReveal from "@/components/ScrollReveal";

interface Goal {
  title: string;
  description: string;
  icon: () => ReactElement;
}

function LifeRingIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="10" cy="10" r="3" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M10 3v2M10 15v2M3 10h2M15 10h2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function WaveIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M2 7c1.5-1.5 3-1.5 4.5 0S9.5 8.5 11 7s3-1.5 4.5 0 3 1.5 4.5 0"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M2 13c1.5-1.5 3-1.5 4.5 0S9.5 14.5 11 13s3-1.5 4.5 0 3 1.5 4.5 0"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TargetIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="10" cy="10" r="4" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="10" cy="10" r="1.25" fill="currentColor" />
    </svg>
  );
}

function StopwatchIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="10" cy="11" r="6.25" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M10 11V7.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M8 2.5h4M10 2.5v2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CapIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M2 8l8-3.5L18 8l-8 3.5L2 8Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M6 9.5V14c0 1 2 2 4 2s4-1 4-2V9.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MedalIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M6 2l1.5 5M14 2l-1.5 5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="10" cy="13" r="4.5" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="10" cy="13" r="1.5" fill="currentColor" />
    </svg>
  );
}

const GOALS: Goal[] = [
  {
    title: "Water safety",
    description: "Calm, confident and safe in any pool.",
    icon: LifeRingIcon,
  },
  {
    title: "Learn to swim",
    description: "From first float to full laps.",
    icon: WaveIcon,
  },
  {
    title: "Fine-tune a stroke",
    description: "Cleaner technique and faster times.",
    icon: TargetIcon,
  },
  {
    title: "Competitive swimming",
    description: "Starts, turns and race pacing.",
    icon: StopwatchIcon,
  },
  {
    title: "High school team prep",
    description: "Ready for tryouts and the season.",
    icon: CapIcon,
  },
  {
    title: "ISL prep",
    description: "Chasing Irvine Swim League champs cuts.",
    icon: MedalIcon,
  },
];

export default function GoalsSection() {
  return (
    <section id="goals" className="scroll-mt-16 bg-section text-text-on-section">
      <div className="mx-auto max-w-content px-page py-16 tablet:py-24">
        <div className="max-w-xl mx-auto text-center flex flex-col gap-3 mb-10 tablet:mb-14">
          <h2 className="text-text-on-section">Built around your swimmer&rsquo;s goal</h2>
          <p className="text-text-secondary-on-section text-base leading-relaxed">
            Every lesson moves toward one goal. Skills are tracked along the
            way, so progress is measured, not guessed. From first-timers to
            high school swimmers.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 tablet:grid-cols-2 desktop:grid-cols-3">
          {GOALS.map((goal, index) => {
            const Icon = goal.icon;
            return (
              <ScrollReveal key={goal.title} delay={index * 40}>
                <article className="h-full rounded-card bg-card text-text-on-section border border-divider-section p-5 flex flex-col gap-3">
                  <span className="inline-flex items-center justify-center w-9 h-9 rounded-button bg-section text-accent-on-section">
                    <Icon />
                  </span>
                  <h3 className="text-text-on-section font-bold text-base font-body">
                    {goal.title}
                  </h3>
                  <p className="text-text-secondary-on-section text-sm leading-relaxed">
                    {goal.description}
                  </p>
                </article>
              </ScrollReveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
