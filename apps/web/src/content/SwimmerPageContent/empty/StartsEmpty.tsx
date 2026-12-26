import styles from "../SwimmerPageContent.module.css";

interface StartsEmptyProps {
  swimmerFirstName: string;
  starts: Array<{ slug: string; name: string }>;
}

export default function StartsEmpty({ swimmerFirstName, starts }: StartsEmptyProps) {
  return (
    <>
      <div className={`${styles.rise} bg-surface-raised border border-border rounded-card p-6 tablet:p-8`}>
        <h2 className="m-0 font-heading text-2xl text-heading">
          Starts get graded part by part
        </h2>
        <p className="mt-3 text-text-secondary">
          Each start has a handful of parts (reaction, acceleration, height, entry, legs). Once
          {" "}{swimmerFirstName}&rsquo;s coach grades them, the breakdown and overall level land here.
        </p>
      </div>

      {starts.length > 0 && (
        <section className={`${styles.rise} ${styles.riseD2} flex flex-col gap-3`}>
          <h3 className="m-0 font-heading text-xl text-heading">Starts to learn</h3>
          <ul className="grid grid-cols-1 gap-3">
            {starts.map((start) => (
              <li
                key={start.slug}
                className="bg-surface-raised border border-border rounded-card p-4 flex items-center justify-between"
              >
                <span className="font-bold text-text">{start.name}</span>
                <span className="text-sm text-text-secondary">Not started</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
