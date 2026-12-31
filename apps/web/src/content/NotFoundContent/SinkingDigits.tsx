import styles from "./SinkingDigits.module.css";

// The digits stand on y=228. The waterline sits around y=188, so it crosses
// only their bottom quarter.
const WATERLINE =
  "M0,188 C47,176 93,176 140,188 C187,200 233,200 280,188 C327,176 373,176 420,188 C467,200 513,200 560,188";
const WATER = `${WATERLINE} L560,268 Q560,300 528,300 L32,300 Q0,300 0,268 Z`;
const AIR = `${WATERLINE} L560,0 L0,0 Z`;

const BUBBLES = [
  { x: 122, y: 218, radius: 4 },
  { x: 100, y: 268, radius: 7 },
  { x: 280, y: 262, radius: 4 },
  { x: 436, y: 224, radius: 5 },
  { x: 404, y: 274, radius: 9 },
];

export default function SinkingDigits() {
  return (
    <svg viewBox="0 0 560 300" aria-hidden="true" focusable="false" className="block h-auto w-full">
      <defs>
        <clipPath id="not-found-air">
          <path d={AIR} />
        </clipPath>
        <clipPath id="not-found-water">
          <path d={WATER} />
        </clipPath>
      </defs>
      <text x="280" y="228" clipPath="url(#not-found-air)" className={`${styles.digits} fill-text-on-section`}>
        404
      </text>
      <path d={WATER} className="fill-accent-on-section/15" />
      {/* Clipped on the group, so the waterline stays put while the digits shift. */}
      <g clipPath="url(#not-found-water)">
        <text x="276" y="230" className={`${styles.digits} fill-accent-on-section/85`}>
          404
        </text>
      </g>
      <path d={WATERLINE} strokeWidth="3" className="fill-none stroke-accent-on-section" />
      <g>
        {BUBBLES.map((bubble) => (
          <circle
            key={`${bubble.x}-${bubble.y}`}
            cx={bubble.x}
            cy={bubble.y}
            r={bubble.radius}
            strokeWidth="1.5"
            className={`${styles.bubble} fill-none stroke-text-secondary-on-section/70`}
          />
        ))}
      </g>
    </svg>
  );
}
