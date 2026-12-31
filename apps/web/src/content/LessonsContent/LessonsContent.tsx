import Link from "next/link";

import {
  LENGTHS_ALLOWED_BY_GROUP,
  SWIMMER_COUNTS,
  priceForLesson,
  type LessonDurationMinutes,
  type SwimmerCount,
} from "@swim-app/shared";

import WaveDivider from "@/components/WaveDivider";
import FaqAgesAnswer from "@/content/HomepageContent/FaqAgesAnswer";
import { formatPrice } from "@/lib/formatPrice";
import { siteLinks } from "@/lib/siteLinks";

const DURATIONS: readonly LessonDurationMinutes[] = [30, 45, 60];

const SIZE_LABEL: Record<SwimmerCount, string> = {
  1: "1 swimmer",
  2: "2 siblings",
  3: "3 siblings",
  4: "4 siblings*",
};

const EXPECTATIONS = [
  {
    title: "I come to you",
    description:
      "Lessons are at your home pool or a nearby community pool in the Irvine area. No pool? Ask and I'll suggest a nearby option.",
  },
  {
    title: "Your goal sets the plan",
    description:
      "Water safety, learning to swim, a cleaner stroke, team tryouts or masters racing. I build each lesson around where you or your swimmer are today.",
  },
  {
    title: "You see the progress",
    description:
      "I rate every skill from 1 to 5 and update the ratings after each evaluation, so you always know what's mastered and what's next.",
  },
] as const;

interface Props {
  isAuthenticatedParent: boolean;
}

export default function LessonsContent({ isAuthenticatedParent }: Props) {
  return (
    <main id="main">
      <section className="bg-background">
        <div className="mx-auto max-w-content px-page py-16 tablet:py-24">
          <div className="max-w-2xl flex flex-col items-start gap-5">
            <h1 className="text-heading">Private swim lessons in Irvine</h1>
            <p className="text-text-secondary text-lg leading-relaxed">
              Just you, your swimmer, or siblings together, with my full
              attention for the whole lesson. I teach kids, teens and adults,
              from first splash to race day.
            </p>
            <BookLink isAuthenticatedParent={isAuthenticatedParent} />
          </div>

          <h2 className="text-heading mt-16 tablet:mt-24 mb-8">What to expect</h2>
          <div className="grid gap-8 tablet:grid-cols-3">
            {EXPECTATIONS.map((expectation) => (
              <div key={expectation.title} className="flex flex-col gap-2">
                <h3 className="text-text text-lg font-bold font-body">
                  {expectation.title}
                </h3>
                <p className="text-text-secondary leading-relaxed">
                  {expectation.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <WaveDivider from="background" to="section" />
      <section className="bg-section text-text-on-section">
        <div className="mx-auto max-w-content px-page py-16 tablet:py-24">
          <h2 className="text-text-on-section mb-4">Who I teach</h2>
          <FaqAgesAnswer />
        </div>
      </section>
      <WaveDivider from="section" to="background" />

      <section className="bg-background">
        <div className="mx-auto max-w-content px-page py-16 tablet:py-24 flex flex-col gap-8">
          <div className="max-w-2xl flex flex-col gap-3">
            <h2 className="text-heading">Pick a lesson length</h2>
            <p className="text-text-secondary leading-relaxed">
              Prices are per lesson, not per swimmer. Siblings share one lesson,
              and I never mix swimmers from different families.
            </p>
          </div>
          <div className="grid gap-4 tablet:grid-cols-3">
            {DURATIONS.map((duration) => (
              <LengthCard key={duration} duration={duration} />
            ))}
          </div>
          <div className="flex flex-col items-start gap-1 text-text-secondary text-sm">
            <p>Swimmers age 3 take 30-minute lessons.</p>
            <p>*Lessons for 4 siblings require my approval.</p>
            <Link
              href="/pricing"
              className="inline-flex items-center min-h-11 text-link font-semibold underline hover:text-link-hover"
            >
              See packages and save 10% or 20%
            </Link>
          </div>
        </div>
      </section>

      <section className="bg-background">
        <div className="mx-auto max-w-content px-page pb-16 tablet:pb-24">
          <div className="rounded-card bg-surface-soft border border-border p-6 tablet:p-10 flex flex-col items-start gap-4">
            <h2 className="text-heading">Ready to get in the water?</h2>
            <p className="text-text-secondary leading-relaxed max-w-xl">
              Bring a training swimsuit, goggles, a kickboard, fins and a towel.
              The{" "}
              {/* A plain link: client navigation would not open the answer. */}
              <a
                href="/faq#faq-bring"
                className="text-text font-semibold underline"
              >
                FAQ has the full list
              </a>
              .
            </p>
            <BookLink isAuthenticatedParent={isAuthenticatedParent} />
          </div>
        </div>
      </section>
      <WaveDivider from="background" to="section" />
    </main>
  );
}

function LengthCard({ duration }: { duration: LessonDurationMinutes }) {
  const groupSizes = SWIMMER_COUNTS.filter((count) =>
    LENGTHS_ALLOWED_BY_GROUP[count].includes(duration),
  );

  return (
    <article className="rounded-card border border-border bg-surface-soft p-6 flex flex-col gap-4">
      <h3 className="text-heading text-2xl">{duration} minutes</h3>
      <ul className="flex flex-col">
        {groupSizes.map((count) => (
          <li
            key={count}
            className="flex items-baseline justify-between gap-4 border-t border-border py-2.5"
          >
            <span className="text-text-secondary">{SIZE_LABEL[count]}</span>
            <span className="text-text font-bold tabular-nums">
              {formatPrice(priceForLesson(duration, count))}
            </span>
          </li>
        ))}
      </ul>
    </article>
  );
}

function BookLink({ isAuthenticatedParent }: Props) {
  const className =
    "inline-flex items-center justify-center rounded-button bg-button-primary-background text-button-primary-text font-bold px-8 h-[52px] transition-[transform,opacity] duration-150 hover:opacity-90 active:scale-[0.97] motion-reduce:transform-none";

  if (isAuthenticatedParent) {
    return (
      <Link href="/dashboard/book" className={className}>
        Book a lesson
      </Link>
    );
  }
  return (
    <a
      href={siteLinks.booking ?? "/signup"}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      Book a lesson
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
