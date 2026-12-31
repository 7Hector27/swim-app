import styles from "./FaqAgesAnswer.module.css";

interface AgeBand {
  ages: string;
  who: string;
  description: string;
  bandClass: string;
}

const BANDS: AgeBand[] = [
  {
    ages: "3 to 5",
    who: "Little swimmers",
    description: "Water comfort, floating and safety basics.",
    bandClass: styles.band1 ?? "",
  },
  {
    ages: "6 to 12",
    who: "Kids",
    description: "Learn to swim, all four strokes and ISL racing.",
    bandClass: styles.band2 ?? "",
  },
  {
    ages: "13 to 17",
    who: "Teens",
    description: "Stroke refinement, club and high school team prep.",
    bandClass: styles.band3 ?? "",
  },
  {
    ages: "18 to 99",
    who: "Adults and masters",
    description: "Learn at any age, or train technique, fitness and racing.",
    bandClass: styles.band4 ?? "",
  },
];

const LEVELS = ["First-timer", "Beginner", "Intermediate", "Competitive"] as const;

export default function FaqAgesAnswer() {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-text-secondary-on-section leading-relaxed text-sm">
        I teach swimmers ages 3 to 99, from first-timers to competitive, high
        school and masters swimmers. Every lesson is private and built around
        where you or your swimmer are today.
      </p>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-3">
        {BANDS.map((band) => (
          <article
            key={band.who}
            className={`${styles.band} ${band.bandClass} rounded-card bg-card text-text-on-section border border-divider-section p-4 flex flex-col gap-2`}
          >
            <p className="font-heading text-2xl text-text-on-section leading-none">
              {band.ages}
              <span className="font-body text-xs text-text-secondary-on-section font-normal ml-1">
                yrs
              </span>
            </p>
            <span className={`${styles.chip} self-start`}>{band.who}</span>
            <p className="text-text-secondary-on-section text-sm leading-snug">
              {band.description}
            </p>
          </article>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm text-text-secondary-on-section mt-1">
        <span>Every level is welcome:</span>
        {LEVELS.map((level) => (
          <span
            key={level}
            className="inline-flex items-center rounded-button border border-divider-section text-text-on-section text-xs font-semibold px-3 py-1"
          >
            {level}
          </span>
        ))}
      </div>
    </div>
  );
}
