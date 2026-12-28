"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

import styles from "./AuthShell.module.css";

// Each path is a seamless, tiled wave twice the visible width so it can scroll
// sideways without a seam.
const WAVE_L1 =
  "M0 40 C 144 24, 144 24, 288 40 S 432 56, 576 40 C 720 24, 720 24, 864 40 S 1008 56, 1152 40 C 1296 24, 1296 24, 1440 40 S 1584 56, 1728 40 C 1872 24, 1872 24, 2016 40 S 2160 56, 2304 40 C 2448 24, 2448 24, 2592 40 S 2736 56, 2880 40";
const WAVE_L2 =
  "M0 40 C 180 18, 180 18, 360 40 S 540 62, 720 40 C 900 18, 900 18, 1080 40 S 1260 62, 1440 40 C 1620 18, 1620 18, 1800 40 S 1980 62, 2160 40 C 2340 18, 2340 18, 2520 40 S 2700 62, 2880 40";
const WAVE_L3 =
  "M0 40 C 240 12, 240 12, 480 40 S 720 68, 960 40 C 1200 12, 1200 12, 1440 40 S 1680 68, 1920 40 C 2160 12, 2160 12, 2400 40 S 2640 68, 2880 40";
const WAVE_L4 =
  "M0 40 C 360 6, 360 6, 720 40 S 1080 74, 1440 40 C 1800 6, 1800 6, 2160 40 S 2520 74, 2880 40";

interface DropSpec {
  id: string;
  dx: string;
  dy: string;
  width: string;
  height: string;
  delay: string;
}

const DROPLETS: DropSpec[] = [
  { id: "l1", dx: "-60px", dy: "-120px", width: "7px", height: "10px", delay: "0.36s" },
  { id: "l2", dx: "-90px", dy: "-95px", width: "6px", height: "9px", delay: "0.37s" },
  { id: "l3", dx: "-40px", dy: "-140px", width: "8px", height: "11px", delay: "0.38s" },
  { id: "r1", dx: "50px", dy: "-130px", width: "7px", height: "10px", delay: "0.39s" },
  { id: "r2", dx: "95px", dy: "-100px", width: "6px", height: "9px", delay: "0.40s" },
  { id: "r3", dx: "65px", dy: "-115px", width: "7px", height: "10px", delay: "0.41s" },
  { id: "l4", dx: "-30px", dy: "-70px", width: "5px", height: "8px", delay: "0.42s" },
  { id: "r4", dx: "35px", dy: "-75px", width: "5px", height: "8px", delay: "0.43s" },
];

export default function AuthHeroWater() {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [isPaused, setIsPaused] = useState(false);

  // Pause the drifting background loops while the hero is off-screen.
  useEffect(() => {
    const node = wrapperRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setIsPaused(!entry.isIntersecting);
      },
      { threshold: 0 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const pausedClass = isPaused ? styles["paused"] : "";

  return (
    <div
      ref={wrapperRef}
      aria-hidden="true"
      className={`${styles["waterWrap"]} ${pausedClass}`}
      data-testid="auth-shell-water"
    >
      <div className={`${styles["layer"]} ${styles["layer1"]}`}>
        <svg
          viewBox="0 0 2880 400"
          preserveAspectRatio="none"
          className={`${styles["wave"]} ${styles["drift1"]}`}
        >
          <path
            d={`${WAVE_L1} L2880 400 L0 400 Z`}
            fill="var(--color-accent-on-section)"
            fillOpacity="0.03"
          />
          <path
            d={WAVE_L1}
            fill="none"
            stroke="var(--color-accent-on-section)"
            strokeOpacity="0.12"
            strokeWidth="1.4"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>

      <div className={`${styles["layer"]} ${styles["layer2"]} ${styles["bob2"]}`}>
        <svg
          viewBox="0 0 2880 400"
          preserveAspectRatio="none"
          className={`${styles["wave"]} ${styles["drift2"]}`}
        >
          <path
            d={`${WAVE_L2} L2880 400 L0 400 Z`}
            fill="var(--color-accent-on-section)"
            fillOpacity="0.05"
          />
          <path
            d={WAVE_L2}
            fill="none"
            stroke="var(--color-accent-on-section)"
            strokeOpacity="0.18"
            strokeWidth="1.4"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>

      <div className={`${styles["layer"]} ${styles["layer3"]} ${styles["bob3"]}`}>
        <svg
          viewBox="0 0 2880 400"
          preserveAspectRatio="none"
          className={`${styles["wave"]} ${styles["drift3"]}`}
        >
          <path
            d={`${WAVE_L3} L2880 400 L0 400 Z`}
            fill="var(--color-accent-on-section)"
            fillOpacity="0.07"
          />
          <path
            d={WAVE_L3}
            fill="none"
            stroke="var(--color-accent-on-section)"
            strokeOpacity="0.26"
            strokeWidth="1.4"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>

      <div className={`${styles["layer"]} ${styles["layer4"]} ${styles["bob4"]}`}>
        <svg
          viewBox="0 0 2880 400"
          preserveAspectRatio="none"
          className={`${styles["wave"]} ${styles["drift4"]}`}
        >
          <path
            d={`${WAVE_L4} L2880 400 L0 400 Z`}
            fill="var(--color-accent-on-section)"
            fillOpacity="0.09"
          />
          <path
            d={WAVE_L4}
            fill="none"
            stroke="var(--color-accent-on-section)"
            strokeOpacity="0.36"
            strokeWidth="1.4"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>

      <div className={styles["splashOrigin"]}>
        <span className={styles["fall"]} />
        <span className={styles["ring"]} style={{ animationDelay: "0.38s" }} />
        <span className={styles["ring"]} style={{ animationDelay: "0.51s" }} />
        <span className={styles["ring"]} style={{ animationDelay: "0.64s" }} />
        {DROPLETS.map((drop) => (
          <span
            key={drop.id}
            className={styles["drop"]}
            style={
              {
                "--dx": drop.dx,
                "--dy": drop.dy,
                width: drop.width,
                height: drop.height,
                animationDelay: drop.delay,
              } as CSSProperties
            }
          />
        ))}
        <span className={styles["flash"]} />
      </div>
    </div>
  );
}
