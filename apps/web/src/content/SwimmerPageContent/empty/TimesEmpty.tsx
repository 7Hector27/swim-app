import styles from "../SwimmerPageContent.module.css";

interface TimesEmptyProps {
  swimmerFirstName: string;
}

export default function TimesEmpty({ swimmerFirstName }: TimesEmptyProps) {
  return (
    <div className={`${styles.rise} bg-surface-raised border border-border rounded-card p-6 tablet:p-8`}>
      <h2 className="m-0 font-heading text-2xl text-heading">
        Meet times show up after {swimmerFirstName}&rsquo;s first race
      </h2>
      <p className="mt-3 text-text-secondary">
        As soon as a time is recorded at a meet, it lands here with the chart, personal best, and
        progress toward the next cut.
      </p>
    </div>
  );
}
