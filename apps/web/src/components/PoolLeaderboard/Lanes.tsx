import type { CSSProperties } from "react";
import {
  MotivationalStandardNameSchema,
  laneFlagPosition,
  type LeaderboardRanking,
} from "@swim-app/shared";

import {
  displayName,
  initialsOf,
  labelFitsLeft,
  lanesNote,
  medalFor,
} from "./helpers";
import styles from "./PoolLeaderboard.module.css";
import type { LeaderboardListView } from "./types";

interface LanesProps {
  list: LeaderboardListView;
  ranking: LeaderboardRanking;
}

// Slowest to fastest: B, BB, A, AA, AAA, AAAA.
const FLAGS = MotivationalStandardNameSchema.options;

function flagStyle(index: number): CSSProperties {
  return {
    "--flag-position": `${laneFlagPosition(index) * 100}%`,
    "--flag-strength": `${35 + (index * 65) / (FLAGS.length - 1)}%`,
  } as CSSProperties;
}

export default function Lanes({ list, ranking }: LanesProps) {
  const note = lanesNote(ranking, list);

  return (
    <section
      aria-label="The lanes"
      className="flex flex-col overflow-hidden rounded-card border border-divider-section bg-card text-text-on-section px-4 pt-5 pb-5 tablet:px-6"
    >
      <header className="flex items-baseline justify-between gap-3">
        <h3 className="flex-none font-body text-sm font-bold text-text-on-section">
          The lanes
        </h3>
        <p className="text-right text-xs text-text-secondary-on-section">
          <span className="tablet:hidden">{note.short}</span>
          <span className="hidden tablet:inline">{note.long}</span>
        </p>
      </header>

      <div className={styles.pool}>
        {list.hasFlags && (
          <div className={styles.flags} aria-hidden="true">
            {FLAGS.map((flag, index) => (
              <span key={flag} className={styles.flag} style={flagStyle(index)}>
                <span className={styles.flagLabel}>{flag}</span>
              </span>
            ))}
          </div>
        )}
        <ol className={styles.lanes}>
          {list.rows.map((row, index) => {
            const name = displayName(row);
            const medal = medalFor(row.rank);
            const isLabelLeft = labelFitsLeft(
              row.lanePosition,
              `${name} ${row.time}`,
            );
            return (
              <li
                key={index}
                className={`${styles.lane} ${medal === null ? styles.plain : styles[medal]}`}
                style={{ "--lane-position": row.lanePosition } as CSSProperties}
              >
                <span className={styles.laneNumber}>{row.rank}</span>
                <div className={styles.track}>
                  <span className={styles.trail} aria-hidden="true" />
                  <div className={styles.carrier}>
                    <span className={styles.marker} aria-hidden="true">
                      {initialsOf(row)}
                    </span>
                    <span
                      className={`${styles.laneLabel} ${
                        isLabelLeft ? styles.labelLeft : styles.labelRight
                      }`}
                    >
                      <strong className="font-bold text-text-on-section">
                        {name}
                      </strong>{" "}
                      <span className="tabular-nums">{row.time}</span>
                      {row.cut !== null && (
                        <span className="sr-only">, {row.cut} cut</span>
                      )}
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        <span className={styles.wall} aria-hidden="true" />
      </div>
    </section>
  );
}
