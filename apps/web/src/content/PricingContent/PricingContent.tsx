"use client";

import { useState } from "react";
import Link from "next/link";

import {
  LENGTHS_ALLOWED_BY_GROUP,
  SWIMMER_COUNTS,
  hourlyRateCents,
  packagePrice,
  priceForLesson,
  type LessonDurationMinutes,
  type SwimmerCount,
} from "@swim-app/shared";

import ContactBlock from "@/components/ContactBlock";
import { formatPrice } from "@/lib/formatPrice";
import { siteLinks } from "@/lib/siteLinks";

// Ordered ascending for the per-lesson card row so 30 min sits on the left.
const DURATIONS: readonly LessonDurationMinutes[] = [30, 45, 60];

const SIZE_LABEL: Record<SwimmerCount, string> = {
  1: "1 swimmer",
  2: "2 siblings",
  3: "3 siblings",
  4: "4 siblings",
};

interface Props {
  isAuthenticatedParent: boolean;
}

export default function PricingContent({ isAuthenticatedParent }: Props) {
  const [swimmerCount, setSwimmerCount] = useState<SwimmerCount>(1);

  const allowedLengths = LENGTHS_ALLOWED_BY_GROUP[swimmerCount];
  const hourly = hourlyRateCents(swimmerCount);
  const perSwimmerPerHour = hourly / swimmerCount;
  const perLessonSub =
    swimmerCount === 1
      ? "One swimmer, one coach."
      : `One lesson for ${swimmerCount} siblings together. That's ${formatPrice(perSwimmerPerHour)} per swimmer for an hour.`;

  const cannonball = packagePrice("cannonball", swimmerCount);
  const deepEnd = packagePrice("deep_end", swimmerCount);
  const packageLabel = swimmerCount === 1 ? "private" : `${swimmerCount}-sibling`;

  return (
    <main id="main" className="bg-background">
      <div className="mx-auto max-w-3xl px-page pt-16 pb-24 tablet:pt-20 tablet:pb-32 flex flex-col gap-8 tablet:gap-10">
        {/* Header */}
        <header className="text-center flex flex-col gap-3 mx-auto max-w-xl">
          <p className="text-eyebrow text-accent font-bold uppercase tracking-[0.08em]">
            Pricing
          </p>
          <h1 className="text-heading">Simple, upfront pricing</h1>
          <p className="text-text-secondary leading-relaxed">
            I offer private lessons for kids, teens and adults, at your home pool
            or a nearby community pool. Pay per lesson, or save with a package.
            Siblings can share a lesson.
          </p>
          <Link
            href="/lessons"
            className="mx-auto inline-flex min-h-11 items-center font-bold text-link transition-colors duration-150 hover:text-link-hover"
          >
            Learn more about lessons
          </Link>
        </header>

        {/* Swimmer-count picker */}
        <section className="flex flex-col items-center gap-3">
          <p id="size-picker-label" className="text-sm font-semibold text-text">
            How many swimmers in the lesson?
          </p>
          <div
            role="group"
            aria-labelledby="size-picker-label"
            className="inline-flex flex-wrap justify-center gap-1 rounded-button border border-border bg-surface-soft p-1"
          >
            {SWIMMER_COUNTS.map((count) => {
              const selected = count === swimmerCount;
              return (
                <button
                  key={count}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setSwimmerCount(count)}
                  data-testid={`pricing-size-${count}`}
                  className={`min-h-[44px] px-5 rounded-button font-semibold text-sm transition-colors duration-150 ${
                    selected
                      ? "bg-button-primary-background text-button-primary-text"
                      : "text-text-secondary hover:text-text"
                  }`}
                >
                  {SIZE_LABEL[count]}
                </button>
              );
            })}
          </div>
          {swimmerCount === 4 && (
            <p
              className="text-sm text-text-secondary"
              data-testid="pricing-four-sibling-note"
            >
              Lessons for 4 siblings require my approval.
            </p>
          )}
        </section>

        {/* Per lesson */}
        <section className="rounded-card bg-surface-soft border border-border p-6 tablet:p-8 flex flex-col gap-5">
          <div>
            <h2 className="text-heading text-xl">Per lesson</h2>
            <p
              className="text-text-secondary text-sm mt-1 leading-relaxed"
              data-testid="pricing-per-lesson-sub"
            >
              {perLessonSub}
            </p>
          </div>
          <div className="grid grid-cols-1 tablet:grid-cols-3 gap-3">
            {DURATIONS.map((duration) => {
              const allowed = allowedLengths.includes(duration);
              if (allowed) {
                return (
                  <article
                    key={duration}
                    data-testid={`pricing-rate-${swimmerCount}-${duration}`}
                    className="rounded-card bg-background border border-border p-5 text-center flex flex-col gap-1"
                  >
                    <p className="text-text-secondary text-sm font-semibold">
                      {duration} min
                    </p>
                    <p className="font-heading font-semibold text-3xl text-heading tabular-nums">
                      {formatPrice(priceForLesson(duration, swimmerCount))}
                    </p>
                    <p className="text-text-secondary text-xs">per lesson</p>
                  </article>
                );
              }
              return (
                <article
                  key={duration}
                  data-testid={`pricing-rate-${swimmerCount}-${duration}`}
                  className="rounded-card bg-transparent border border-dashed border-border p-5 text-center flex flex-col gap-1 text-text-secondary"
                >
                  <p className="text-sm font-semibold">{duration} min</p>
                  <p className="font-heading font-semibold text-base">Not offered</p>
                  <p className="text-xs">
                    for {swimmerCount} {swimmerCount === 1 ? "swimmer" : "swimmers"}
                  </p>
                </article>
              );
            })}
          </div>
        </section>

        {/* Packages */}
        <section className="rounded-card bg-surface-soft border border-border p-6 tablet:p-8 flex flex-col gap-5">
          <div>
            <h2 className="text-heading text-xl">Packages</h2>
            <p className="text-text-secondary text-sm mt-1 leading-relaxed">
              Prepay for lesson credit and save. Credit goes on your balance, every lesson
              draws from it, and it never expires.
            </p>
          </div>
          <div className="grid grid-cols-1 tablet:grid-cols-2 gap-4">
            {/* Cannonball */}
            <article
              data-testid={`pricing-package-cannonball-${swimmerCount}`}
              className="relative rounded-card bg-background border border-border p-5 flex flex-col gap-2"
            >
              <h3 className="text-heading text-lg">Cannonball</h3>
              <span className="self-start inline-flex items-center rounded-button border border-success/30 text-success text-xs font-semibold px-2.5 py-1">
                10% off
              </span>
              <p className="font-heading font-semibold text-3xl text-heading tabular-nums mt-2">
                {formatPrice(cannonball.priceCents)}
              </p>
              <p className="text-text-secondary text-sm">
                Get{" "}
                <span className="text-text font-semibold">
                  {formatPrice(cannonball.creditCents)}
                </span>{" "}
                of lesson credit
              </p>
              <ul className="list-disc list-outside ml-5 mt-1 text-text-secondary text-sm leading-relaxed flex flex-col gap-1">
                <li>About 10 hours of {packageLabel} lessons</li>
                <li>Use it for any lesson length</li>
              </ul>
            </article>

            {/* Deep End — best value */}
            <article
              data-testid={`pricing-package-deep_end-${swimmerCount}`}
              className="relative rounded-card bg-background border-2 border-accent p-5 flex flex-col gap-2"
            >
              <span className="absolute -top-3 left-5 inline-flex items-center rounded-button bg-accent text-on-accent text-xs font-semibold px-2.5 py-1">
                Best value
              </span>
              <h3 className="text-heading text-lg">Deep End</h3>
              <span className="self-start inline-flex items-center rounded-button border border-success/30 text-success text-xs font-semibold px-2.5 py-1">
                20% off
              </span>
              <p className="font-heading font-semibold text-3xl text-heading tabular-nums mt-2">
                {formatPrice(deepEnd.priceCents)}
              </p>
              <p className="text-text-secondary text-sm">
                Get{" "}
                <span className="text-text font-semibold">
                  {formatPrice(deepEnd.creditCents)}
                </span>{" "}
                of lesson credit
              </p>
              <ul className="list-disc list-outside ml-5 mt-1 text-text-secondary text-sm leading-relaxed flex flex-col gap-1">
                <li>About 20 hours of {packageLabel} lessons</li>
                <li>Use it for any lesson length</li>
              </ul>
            </article>
          </div>
        </section>

        {/* Info cards */}
        <section className="grid grid-cols-1 tablet:grid-cols-3 gap-3">
          <article className="rounded-card bg-surface-soft border border-border p-5 flex flex-col gap-2">
            <h3 className="text-heading text-base">What&rsquo;s a group lesson?</h3>
            <p className="text-text-secondary text-sm leading-relaxed">
              Brothers and sisters from the same family, sharing one lesson. Swimmers from
              different families are never mixed. Lessons for 4 siblings require my
              approval.
            </p>
          </article>
          <article className="rounded-card bg-surface-soft border border-border p-5 flex flex-col gap-2">
            <h3 className="text-heading text-base">How does credit work?</h3>
            <p className="text-text-secondary text-sm leading-relaxed">
              Add credit or buy a package, then book. Each lesson takes its price from your
              balance. Leftover credit never expires.
            </p>
          </article>
          <article className="rounded-card bg-surface-soft border border-border p-5 flex flex-col gap-2">
            <h3 className="text-heading text-base">Need to cancel?</h3>
            <p className="text-text-secondary text-sm leading-relaxed">
              Cancel or reschedule from the app. The full price goes back to your
              balance. Please give as much notice as you can.
            </p>
          </article>
        </section>

        {/* Contact */}
        <section className="flex justify-center">
          <div className="w-full max-w-xl">
            <ContactBlock prompt="Questions about pricing? Contact me." />
          </div>
        </section>

        {/* Book CTA */}
        <section className="flex justify-center">
          {isAuthenticatedParent ? (
            <Link
              href="/dashboard/book"
              className="inline-flex items-center justify-center rounded-button bg-button-primary-background text-button-primary-text font-bold px-8 h-[52px] transition-opacity duration-150 hover:opacity-90 active:scale-[0.97]"
            >
              Book a lesson
            </Link>
          ) : (
            <a
              href={siteLinks.booking ?? "/signup"}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center rounded-button bg-button-primary-background text-button-primary-text font-bold px-8 h-[52px] transition-opacity duration-150 hover:opacity-90 active:scale-[0.97]"
            >
              Book a lesson
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
        </section>
      </div>
    </main>
  );
}
