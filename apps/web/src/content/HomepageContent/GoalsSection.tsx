import type { CSSProperties, ReactElement } from "react";

import ScrollReveal from "@/components/ScrollReveal";

import styles from "./GoalsSection.module.css";

interface Goal {
  title: string;
  description: string;
  icon: () => ReactElement;
}

interface Lane {
  numeral: number;
  name: string;
  laneClass: string;
  goals: Goal[];
}

function LifeRingIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4" />
      <path d="M5.6 5.6l3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6" />
    </svg>
  );
}

function WaveIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M3 9c2 0 2-1.5 4.5-1.5S9.5 9 12 9s2.5-1.5 4.5-1.5S19 9 21 9" />
      <path d="M3 15c2 0 2-1.5 4.5-1.5S9.5 15 12 15s2.5-1.5 4.5-1.5S19 15 21 15" />
    </svg>
  );
}

function TargetIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
    </svg>
  );
}

function StopwatchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2.5 2M10 2h4M12 2v3" />
    </svg>
  );
}

function CapIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 9l10-5 10 5-10 5-10-5z" />
      <path d="M6 11v5c2 2 10 2 12 0v-5" />
    </svg>
  );
}

function MedalIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="15" r="6" />
      <path d="M8.5 9.5L6 3h4l2 4 2-4h4l-2.5 6.5" />
    </svg>
  );
}

function MastersIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M3 17c2 0 2-1.5 4.5-1.5S9.5 17 12 17s2.5-1.5 4.5-1.5S19 17 21 17" />
      <circle cx="15" cy="7" r="2" />
      <path d="M5 13l4-4 3 2 4-1" />
    </svg>
  );
}

const LANES: Lane[] = [
  {
    numeral: 1,
    name: "Get comfortable",
    laneClass: styles.lane1 ?? "",
    goals: [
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
    ],
  },
  {
    numeral: 2,
    name: "Build the strokes",
    laneClass: styles.lane2 ?? "",
    goals: [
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
    ],
  },
  {
    numeral: 3,
    name: "Race and go further",
    laneClass: styles.lane3 ?? "",
    goals: [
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
      {
        title: "Masters swimming",
        description: "Technique, fitness and race prep for adults.",
        icon: MastersIcon,
      },
    ],
  },
];

// Fixed positions so SSR and client HTML match. Small set — the section
// stays calm. Reduced-motion is handled in the CSS module.
interface Bubble {
  left: string;
  size: number;
  duration: number;
  delay: number;
  reducedTop: string;
}

const BUBBLES: Bubble[] = [
  { left: "6%", size: 46, duration: 14, delay: 0, reducedTop: "40%" },
  { left: "18%", size: 22, duration: 13, delay: 4, reducedTop: "65%" },
  { left: "48%", size: 28, duration: 15, delay: 10, reducedTop: "30%" },
  { left: "76%", size: 16, duration: 12, delay: 7, reducedTop: "70%" },
  { left: "91%", size: 34, duration: 14, delay: 2, reducedTop: "45%" },
];

function Bubbles() {
  return (
    <div aria-hidden="true" className={styles.bubbleField}>
      {BUBBLES.map((bubble, index) => (
        <span
          key={index}
          className={styles.bubble}
          style={
            {
              left: bubble.left,
              width: `${bubble.size}px`,
              height: `${bubble.size}px`,
              "--rise-duration": `${bubble.duration}s`,
              "--rise-delay": `-${bubble.delay}s`,
              "--reduced-top": bubble.reducedTop,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

export default function GoalsSection() {
  return (
    <section
      id="goals"
      className="relative overflow-hidden scroll-mt-16 bg-section text-text-on-section"
    >
      <Bubbles />
      <div className="relative mx-auto max-w-content px-page py-16 tablet:py-24">
        <div className="max-w-xl mx-auto text-center flex flex-col gap-3 mb-10 tablet:mb-14">
          <p className="text-eyebrow text-accent-on-section font-bold uppercase tracking-[0.1em]">
            Pick your lane
          </p>
          <h2 className="text-text-on-section">
            Where do you want to go in the water?
          </h2>
          <p className="text-text-secondary-on-section text-base leading-relaxed">
            Every lesson moves toward one goal, and every skill is tracked
            along the way. For kids, teens and adults, from first splash to
            masters.
          </p>
        </div>

        <div className={styles.lanes}>
          {LANES.flatMap((lane, laneIndex) => {
            const items: ReactElement[] = [
              <ScrollReveal
                key={`lane-${lane.numeral}`}
                delay={laneIndex * 80}
                className={`${styles.lane} ${lane.laneClass}`}
              >
                <div className={styles.laneHead}>
                  <span className={styles.laneNum}>{lane.numeral}</span>
                  <span className={styles.laneTitle}>
                    <small className={styles.laneEyebrow}>
                      Lane {lane.numeral}
                    </small>
                    <b className={styles.laneName}>{lane.name}</b>
                  </span>
                </div>
                <div className={styles.cards}>
                  {lane.goals.map((goal) => {
                    const Icon = goal.icon;
                    return (
                      <article
                        key={goal.title}
                        className={`${styles.card} rounded-card bg-card text-text-on-section border border-divider-section`}
                      >
                        <span className={styles.cardIcon}>
                          <Icon />
                        </span>
                        <div>
                          <h3 className="text-text-on-section font-bold text-base font-body mb-1">
                            {goal.title}
                          </h3>
                          <p className="text-text-secondary-on-section text-sm leading-snug">
                            {goal.description}
                          </p>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </ScrollReveal>,
            ];
            if (laneIndex < LANES.length - 1) {
              items.push(
                <div
                  key={`rope-${lane.numeral}`}
                  aria-hidden="true"
                  className={`${styles.rope} ${laneIndex === 0 ? styles.ropeA : styles.ropeB}`}
                />,
              );
            }
            return items;
          })}
        </div>

        <p className="text-center mt-10 text-sm text-text-secondary-on-section">
          Not sure which lane?{" "}
          <a
            href="/signup"
            className="text-accent-on-section font-semibold hover:underline"
          >
            Book a first lesson
          </a>{" "}
          and I&rsquo;ll help you pick.
        </p>
      </div>
    </section>
  );
}
