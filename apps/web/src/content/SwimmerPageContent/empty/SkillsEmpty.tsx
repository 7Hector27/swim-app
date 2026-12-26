import styles from "../SwimmerPageContent.module.css";

interface SkillsEmptyProps {
  swimmerFirstName: string;
  // When score history is reachable but no skills are rated yet, the API
  // still returns the full category catalog so we can show the group
  // placeholders. Null when the catalog fetch failed.
  groups: Array<{ name: string; totalCount: number }> | null;
}

const LEVEL_BUCKETS: Array<{ name: string; range: string }> = [
  { name: "Emerging", range: "Just starting" },
  { name: "Developing", range: "Working on it" },
  { name: "Competent", range: "Reliable" },
  { name: "Advanced", range: "Consistent" },
  { name: "Mastery", range: "Race-ready" },
];

export default function SkillsEmpty({ swimmerFirstName, groups }: SkillsEmptyProps) {
  return (
    <>
      <div className={`${styles.rise} bg-surface-raised border border-border rounded-card p-6 tablet:p-8`}>
        <h2 className="m-0 font-heading text-2xl text-heading">
          Each skill lives on a 1 to 5 scale
        </h2>
        <p className="mt-3 text-text-secondary">
          {swimmerFirstName}&rsquo;s coach rates every skill from Emerging to Mastery. A rating
          shows up here after the next session.
        </p>
        <ul className="mt-5 grid grid-cols-1 tablet:grid-cols-5 gap-2">
          {LEVEL_BUCKETS.map((bucket, index) => (
            <li
              key={bucket.name}
              className="rounded-card border border-border p-3 text-center"
              style={{
                background: `var(--color-grade-${index + 1})`,
                color: `var(--color-grade-${index + 1}-fg)`,
              }}
            >
              <div className="font-bold">{index + 1}</div>
              <div className="font-bold text-sm">{bucket.name}</div>
              <div className="text-xs opacity-80">{bucket.range}</div>
            </li>
          ))}
        </ul>
      </div>

      {groups && groups.length > 0 && (
        <section className={`${styles.rise} ${styles.riseD2} flex flex-col gap-3`}>
          <h3 className="m-0 font-heading text-xl text-heading">Groups to watch</h3>
          <ul className="grid grid-cols-1 tablet:grid-cols-2 gap-3">
            {groups.map((group) => (
              <li
                key={group.name}
                className="bg-surface-raised border border-border rounded-card p-4 flex items-center justify-between"
              >
                <span className="font-bold text-text">{group.name}</span>
                <span className="text-sm text-text-secondary">0 of {group.totalCount} rated</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
