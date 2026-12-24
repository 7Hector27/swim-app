import Link from "next/link";

import type { ParentSwimmer, ParentSwimmerSummary } from "@swim-app/shared";

import { paletteFor, type AvatarPaletteEntry } from "@/lib/avatarPalette";

import styles from "./ParentProgressContent.module.css";

const LA = "America/Los_Angeles";
const ROPE_SEGMENTS = 16;

interface Props {
  swimmers: ParentSwimmer[];
  summaries: ParentSwimmerSummary[];
}

export default function ParentProgressContent({ swimmers, summaries }: Props) {
  const summariesById = new Map(
    summaries.map((summary) => [summary.swimmerId, summary]),
  );

  return (
    <div className="flex flex-col flex-1 bg-background">
      <main id="main-content" className="flex-1 flex flex-col">
        <ProgressHero />
        {/* Content wrapper is flex-1 so bg-background fills the viewport
            when there are only a couple of swimmers; the footer stays
            pinned to the bottom instead of floating up with a visible
            gap of empty background between it and the last card.
            Side padding uses px-page (20px phone, 24px tablet+desktop
            via tokens.css) to match every other parent page. Vertical
            rhythm: wave → first card is 40 / 48 / 64px, last card →
            footer is 80 / 96 / 128px — scaled from the parent-side
            convention (AccountContent, HouseholdSettingsContent) so
            the page breathes at every size. */}
        <div className="flex-1 mx-auto w-full max-w-content px-page pt-10 pb-20 tablet:pt-12 tablet:pb-24 desktop:pt-16 desktop:pb-32">
          <ul
            className="grid grid-cols-1 gap-4 tablet:gap-5 desktop:grid-cols-2"
            data-testid="parent-progress-picker-list"
          >
            {swimmers.map((swimmer, index) => (
              <SwimmerPickerCard
                key={swimmer.id}
                swimmer={swimmer}
                summary={summariesById.get(swimmer.id) ?? null}
                colorIndex={index}
              />
            ))}
          </ul>
        </div>
      </main>
    </div>
  );
}

function ProgressHero() {
  return (
    // isolate creates a new stacking + containing-block context so
    // absolutely-positioned decorations (bubbles, wave) can't bleed
    // horizontally into the page or vertically into the header above.
    // overflow-clip beats overflow-hidden for this case because clip
    // doesn't establish a scroll container; the decorations are
    // visually clipped at the section's painted box with no chance of
    // growing the ancestor's scrollWidth.
    // Hero vertical rhythm: pt gives the PROGRESS tag room to breathe
    // below the nav (40 / 56 / 64px), pb opens space between the
    // subtitle and the wave (56 / 80 / 96px). px-page matches the
    // other parent pages.
    <section className="relative isolate overflow-clip bg-section text-text-on-section pb-14 tablet:pb-20 desktop:pb-24">
      <BubbleLayer />
      <div className="relative mx-auto w-full max-w-content px-page pt-10 tablet:pt-14 desktop:pt-16">
        <span
          className={`inline-flex items-center h-[26px] px-2.5 rounded-full bg-white/15 text-xs font-bold tracking-wider ${styles.heroItem}`}
        >
          PROGRESS
        </span>
        <h1
          className={`mt-2.5 font-heading font-bold text-2xl leading-[1.1] desktop:text-4xl ${styles.heroItem}`}
        >
          Let&rsquo;s see the progress.
        </h1>
        <p
          className={`mt-2 text-sm text-text-secondary-on-section desktop:text-base ${styles.heroItem}`}
        >
          Tap a swimmer to see their skills and times.
        </p>
      </div>
      {/* Local wave shaped and sized to match the mock: 28px on phone
          / 40px on desktop, gentle curve, filled with the page
          background token so there's no visible seam between the hero
          and the cards below. WaveDivider isn't used here because its
          wrapping band (56–110px) is taller than this hero needs. */}
      <svg
        aria-hidden="true"
        viewBox="0 0 390 28"
        preserveAspectRatio="none"
        className="absolute left-0 -bottom-px w-full h-7 desktop:h-10"
      >
        <path
          d="M0 14 C 48 0, 97 0, 146 14 S 244 28, 292 14 S 360 4, 390 12 L390 28 L0 28 Z"
          fill="var(--color-background)"
        />
      </svg>
    </section>
  );
}

// Three decorative bubbles aligned top-right, each rising on its own
// phase so they never pulse together. Positions mirror the phone mock
// (bubble 1 at top 18px, bubble 2 at 44px, bubble 3 at 62px) so all
// three stay clear of the nav above and the subtitle below. On
// desktop, they're anchored at a percentage of the hero width so the
// cluster sits roughly where the mock places them.
function BubbleLayer() {
  return (
    <>
      <span
        aria-hidden="true"
        className={`${styles.bubble} pointer-events-none absolute rounded-full border-2 border-white/35
          right-[34px] top-[18px] w-[18px] h-[18px]
          desktop:right-[22%] desktop:top-8`}
        style={{ animationDuration: "7s", animationDelay: "-1.5s" }}
      />
      <span
        aria-hidden="true"
        className={`${styles.bubble} pointer-events-none absolute rounded-full border-2 border-white/25
          right-16 top-11 w-2.5 h-2.5
          desktop:right-[25%] desktop:top-16`}
        style={{ animationDuration: "8.5s", animationDelay: "-4s" }}
      />
      <span
        aria-hidden="true"
        className={`${styles.bubble} pointer-events-none absolute rounded-full border-2 border-white/20
          right-[26px] top-[62px] w-[7px] h-[7px]
          desktop:right-[21%] desktop:top-20`}
        style={{ animationDuration: "6.5s", animationDelay: "-2.8s" }}
      />
    </>
  );
}

interface SwimmerPickerCardProps {
  swimmer: ParentSwimmer;
  summary: ParentSwimmerSummary | null;
  colorIndex: number;
}

function SwimmerPickerCard({
  swimmer,
  summary,
  colorIndex,
}: SwimmerPickerCardProps) {
  const palette = paletteFor(colorIndex);
  const initial = swimmer.firstName[0]?.toUpperCase() ?? "";
  const lastRated = summary?.lastEvaluatedOn
    ? `Last rated ${formatShortDate(summary.lastEvaluatedOn)}`
    : "Not rated yet";
  const nextSkillName = summary?.nextSkill?.skillName ?? null;
  const skillsRated = summary?.skillsRated ?? null;

  return (
    <li>
      <Link
        href={`/dashboard/swimmers/${swimmer.id}/progress`}
        className={`block rounded-card border border-border bg-surface-raised p-4 desktop:p-5 ${styles.card}`}
      >
        <div className="flex items-center gap-3">
          <div
            aria-hidden="true"
            className={`flex-shrink-0 flex items-center justify-center w-[52px] h-[52px] rounded-[16px] font-heading font-bold text-xl ${palette.light} ${palette.dark}`}
          >
            {initial}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-heading font-bold text-xl leading-[1.15] text-text truncate">
              {swimmer.firstName} {swimmer.lastName}
            </p>
            <p className="mt-0.5 text-sm text-text-secondary truncate">{lastRated}</p>
          </div>
          <span
            aria-hidden="true"
            className={`flex-shrink-0 flex items-center justify-center w-9 h-9 rounded-full bg-surface-soft text-accent ${styles.chevron}`}
          >
            <ChevronIcon />
          </span>
        </div>

        {nextSkillName && (
          <div
            className={`mt-3.5 inline-flex items-center gap-1.5 h-[30px] px-3 rounded-full text-xs font-bold ${palette.light} ${palette.dark}`}
          >
            <SwimmerIcon />
            Working on {nextSkillName}
          </div>
        )}

        {skillsRated && skillsRated.total > 0 && (
          <RopeProgress palette={palette} rated={skillsRated.rated} total={skillsRated.total} />
        )}
      </Link>
    </li>
  );
}

interface RopeProgressProps {
  palette: AvatarPaletteEntry;
  rated: number;
  total: number;
}

function RopeProgress({ palette, rated, total }: RopeProgressProps) {
  const ratio = Math.min(1, Math.max(0, rated / total));
  const rawFilled = Math.round(ratio * ROPE_SEGMENTS);
  // At least one filled segment when the swimmer has any ratings at all —
  // a swimmer with 1 of 126 would otherwise round to zero and look empty.
  const filled = rated > 0 ? Math.max(1, rawFilled) : 0;
  const percent = Math.round(ratio * 100);

  return (
    <>
      <div
        className="mt-3.5 flex gap-[3px] items-center w-full max-w-full overflow-hidden"
        role="progressbar"
        aria-valuenow={rated}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label={`${rated} of ${total} skills rated`}
      >
        {Array.from({ length: ROPE_SEGMENTS }, (_segment, index) => {
          const isFilled = index < filled;
          return (
            <span
              key={index}
              className={`flex-1 min-w-0 h-2 rounded-full ${styles.ropeSegment} ${
                isFilled ? palette.fill : "bg-border"
              }`}
              style={{
                animationDelay: `${420 + Math.round((300 / Math.max(1, filled)) * index)}ms`,
              }}
            />
          );
        })}
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-text-secondary">
        <span>
          <b className="font-bold text-text">{rated}</b> of {total} skills rated
        </span>
        <span className="tabular-nums">{percent}%</span>
      </div>
    </>
  );
}

function formatShortDate(ymd: string): string {
  const [year, month, day] = ymd.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return ymd;
  // Noon UTC avoids the DST / timezone edge where parsing a bare YYYY-MM-DD
  // can roll the day back in Pacific time.
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    month: "short",
    day: "numeric",
  }).formatToParts(date);
  const m = parts.find((part) => part.type === "month")?.value ?? "";
  const d = parts.find((part) => part.type === "day")?.value ?? "";
  return `${m} ${d}`;
}

function ChevronIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function SwimmerIcon() {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 16c2 0 2-2 4-2s2 2 4 2 2-2 4-2 2 2 4 2 2-2 4-2" />
      <circle cx="15" cy="7" r="2" />
    </svg>
  );
}
