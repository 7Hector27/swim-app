import NextLessonHero from "@/components/NextLessonHero";
import { BookLink } from "@/components/BookGate";

import {
  buildReturningHeroCopy,
  type FeaturedReturningSwimmer,
} from "./returningState";
import styles from "./ReturningFamilyHero.module.css";

const LA = "America/Los_Angeles";

interface Props {
  featured: FeaturedReturningSwimmer;
  canBook: boolean;
}

// Returning-family hero: replaces NextLessonCard on /dashboard when the
// household has at least one completed lesson and nothing upcoming. Reuses
// the shared NextLessonHero shell (dark gradient, ambient glow + bubbles +
// waves, one-shot card entrance) so this variant and the Next-Lesson variant
// can never drift apart.
//
// Copy, pronouns, and fallback branches are resolved up front by
// buildReturningHeroCopy; this component just renders what it's handed.
export default function ReturningFamilyHero({ featured, canBook }: Props) {
  const { headline, body } = buildReturningHeroCopy(featured);
  const shortDate = formatShortDate(featured.lastPastAtIso);

  return (
    <NextLessonHero>
      <div className="relative flex flex-col min-[1024px]:flex-row min-[1024px]:items-start min-[1024px]:gap-7">
        <div className="flex-1 min-w-0">
          <div className={`flex gap-2 ${styles.item}`}>
            <span className="inline-flex items-center h-[26px] px-2.5 rounded-full bg-white/20 text-xs font-bold tracking-wider">
              KEEP IT GOING
            </span>
            <span className="inline-flex items-center h-[26px] px-2.5 rounded-full bg-hero-chip-background text-hero-chip-text text-xs font-bold">
              Last lesson {shortDate}
            </span>
          </div>

          <p
            className={`mt-3.5 font-heading font-bold text-2xl leading-[1.05] min-[1024px]:text-4xl ${styles.item}`}
          >
            {headline}
          </p>
          {canBook && (
            <p
              className={`mt-2 text-base text-hero-text-secondary leading-relaxed max-w-[440px] ${styles.item}`}
            >
              {renderBody(body, featured.nextSkillName)}
            </p>
          )}

          {featured.skillsRated && (
            <div
              className={`mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-hero-text-body ${styles.item}`}
            >
              <span className="inline-flex items-center gap-2 font-semibold">
                <CheckIcon />
                {featured.skillsRated.rated} of {featured.skillsRated.total} skills rated
              </span>
            </div>
          )}
        </div>

        {canBook && (
          <div
            className={`relative mt-4 min-[1024px]:mt-0 min-[1024px]:w-[220px] min-[1024px]:flex-none flex flex-col justify-center ${styles.item}`}
          >
            <BookLink
              href={featured.bookHref}
              className={`flex items-center justify-center h-[46px] px-4.5 rounded-full bg-white text-hero-chip-text font-bold text-base ${styles.actionButton}`}
            >
              Book next lesson
            </BookLink>
          </div>
        )}
      </div>
    </NextLessonHero>
  );
}

// The copy builder inlines the next-skill name as plain text. The mock
// emphasizes it in white bold inside the sentence, so we re-insert a <b>
// when the body matches the happy-path shape. Falls back to plain text when
// the next skill is missing (fallback branch).
function renderBody(body: string, nextSkillName: string | null): React.ReactNode {
  if (nextSkillName === null) return body;
  const needle = `Next up is ${nextSkillName},`;
  const index = body.indexOf(needle);
  if (index < 0) return body;
  return (
    <>
      {body.slice(0, index)}
      Next up is <b className="text-white font-bold">{nextSkillName}</b>
      {body.slice(index + needle.length - 1)}
    </>
  );
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    weekday: "short",
    month: "short",
    day: "numeric",
  }).formatToParts(date);
  const weekday = parts.find((part) => part.type === "weekday")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${weekday}, ${month} ${day}`;
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="var(--color-hero-check)"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path className={styles.check} d="M5 12.5l4.5 4.5L19 7.5" pathLength={24} />
    </svg>
  );
}
