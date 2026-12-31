// Short homepage version of the ages answer: one intro line plus four
// age-band chips. The /faq page keeps the richer FaqAgesAnswer cards.

import styles from "@/components/FaqAgesAnswer/FaqAgesAnswer.module.css";

interface AgeChip {
  ages: string;
  who: string;
  bandClass: string;
}

const CHIPS: AgeChip[] = [
  { ages: "3 to 5", who: "Little swimmers", bandClass: styles.band1 ?? "" },
  { ages: "6 to 12", who: "Kids", bandClass: styles.band2 ?? "" },
  { ages: "13 to 17", who: "Teens", bandClass: styles.band3 ?? "" },
  { ages: "18 to 99", who: "Adults and masters", bandClass: styles.band4 ?? "" },
];

export default function FaqAgesChips() {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-text-secondary-on-section leading-relaxed text-sm">
        Ages 3 to 99, from first-timers to competitive, high school and masters
        swimmers.
      </p>
      <div className="flex flex-wrap gap-2">
        {CHIPS.map((chip) => (
          <span
            key={chip.who}
            className={`${chip.bandClass} inline-flex items-center gap-2 rounded-button bg-card text-text-on-section border border-divider-section px-3 py-1.5 text-xs`}
          >
            <span className="font-heading text-sm text-text-on-section leading-none">
              {chip.ages}
            </span>
            <span className="text-text-secondary-on-section">{chip.who}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
