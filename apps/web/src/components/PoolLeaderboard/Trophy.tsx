import type { MedalTone } from "./helpers";
import styles from "./PoolLeaderboard.module.css";

interface TrophyProps {
  initials: string;
  medal: MedalTone;
}

export default function Trophy({ initials, medal }: TrophyProps) {
  return (
    <svg
      viewBox="0 0 80 86"
      aria-hidden="true"
      className={`${styles.trophy} ${styles[medal]}`}
      fill="currentColor"
    >
      <path
        d="M18 8H5v8c0 12 7 20 19 21M62 8h13v8c0 12-7 20-19 21"
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
      />
      <path d="M16 2h48v26c0 15-10 25-24 25S16 43 16 28z" />
      <path d="M36 52h8v12h-8zM25 64h30l3 10H22zM18 75h44v9H18z" />
      <path
        className={styles.trophyShade}
        d="M21 8h5v20c0 7 3 12 7 16-8-3-12-9-12-17z"
      />
      <text x="40" y="33" textAnchor="middle" className={styles.trophyInitials}>
        {initials}
      </text>
    </svg>
  );
}
