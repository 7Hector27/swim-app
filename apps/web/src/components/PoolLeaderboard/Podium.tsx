import type { LeaderboardRanking } from "@swim-app/shared";

import {
  ageLine,
  blocksNote,
  displayName,
  initialsOf,
  medalFor,
  podiumSubline,
} from "./helpers";
import styles from "./PoolLeaderboard.module.css";
import Trophy from "./Trophy";
import type { LeaderboardListView } from "./types";

interface PodiumProps {
  list: LeaderboardListView;
  ranking: LeaderboardRanking;
}

// Read in rank order, shown as 2nd, 1st, 3rd.
const SLOT_ORDER = ["order-2", "order-1", "order-3"] as const;

export default function Podium({ list, ranking }: PodiumProps) {
  return (
    <section
      aria-label="On the blocks"
      className="relative flex flex-col overflow-hidden rounded-card border border-divider-section desktop:self-start"
    >
      <header className="flex items-baseline justify-between gap-3 px-4 pt-5 tablet:px-6">
        <h3 className="font-body text-sm font-bold text-text-on-section">
          On the blocks
        </h3>
        <p className="text-xs text-text-secondary-on-section">
          {blocksNote(list)}
        </p>
      </header>

      <ol className="mt-5 flex flex-1 items-end gap-2 px-3 tablet:gap-3 tablet:px-6">
        {list.rows.slice(0, 3).map((row, index) => {
          const medal = medalFor(row.rank) ?? "bronze";
          const subline = podiumSubline(ranking, row);
          return (
            <li
              key={index}
              className={`${SLOT_ORDER[index]} flex min-w-0 flex-1 flex-col items-center text-center ${
                medal === "gold" ? styles.winner : ""
              }`}
            >
              <Trophy initials={initialsOf(row)} medal={medal} />
              <p
                className={`${styles.name} mt-2 w-full font-heading text-text-on-section`}
              >
                {displayName(row)}
              </p>
              <p className="mt-1 text-xs text-text-secondary-on-section">
                {ageLine(row)}
              </p>
              {row.cut !== null && (
                <p className="mt-2 rounded-full bg-cut-chip-background px-3 py-1 text-xs font-extrabold text-cut-chip-text">
                  {row.cut}
                  <span className="sr-only"> cut</span>
                </p>
              )}
              {subline !== null && (
                <p className="mt-2 line-clamp-2 text-xs text-text-secondary-on-section">
                  {subline}
                </p>
              )}
              <p
                className={`${styles.time} mt-1.5 font-heading tabular-nums text-text-on-section`}
              >
                {row.time}
              </p>
              <div className={`${styles.block} ${styles[medal]} mt-3 w-full`}>
                <span className={styles.blockTop} aria-hidden="true" />
                <span
                  className={`${styles.blockFace} font-heading text-text-on-section`}
                >
                  <span className="sr-only">Rank </span>
                  {row.rank}
                  <span className={styles.blockGrip} aria-hidden="true" />
                </span>
              </div>
            </li>
          );
        })}
      </ol>

      <svg
        viewBox="0 0 400 26"
        preserveAspectRatio="none"
        aria-hidden="true"
        className={styles.water}
      >
        <path
          className={styles.waterBack}
          d="M0 8q33-8 66 0t67 0 67 0 67 0 67 0 66 0v18H0z"
        />
        <path
          className={styles.waterFront}
          d="M0 12q25 7 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0v14H0z"
        />
      </svg>
    </section>
  );
}
