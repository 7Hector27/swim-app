"use client";

import { useState } from "react";

import {
  SWIMMER_COUNTS,
  hourlyRateCents,
  type LessonDurationMinutes,
  type SwimmerCount,
} from "@swim-app/shared";

import LaneRope from "@/components/LaneRope";
import { formatPrice } from "@/lib/formatPrice";
import { SWIMMER_COUNT_LABEL } from "@/lib/swimmerCountLabels";

import PackageCard from "./PackageCard";
import PriceTile from "./PriceTile";

const DURATIONS: readonly LessonDurationMinutes[] = [30, 45, 60];

const NOTE: Partial<Record<SwimmerCount, string>> = {
  1: "Swimmers age 3 take 30-minute lessons.",
  4: "Lessons for 4 siblings require my approval.",
};

function leadFor(swimmerCount: SwimmerCount): string {
  if (swimmerCount === 1) return "One swimmer, one coach.";
  const perSwimmer = formatPrice(hourlyRateCents(swimmerCount) / swimmerCount);
  return `One lesson for ${swimmerCount} siblings together. That's ${perSwimmer} per swimmer for an hour.`;
}

// The picker drives both the lesson prices and the packages.
export default function PriceOptions() {
  const [swimmerCount, setSwimmerCount] = useState<SwimmerCount>(1);

  return (
    <>
      <section className="rounded-media border border-border bg-surface-soft p-4 tablet:p-8">
        <div className="flex flex-col gap-5 desktop:flex-row desktop:items-end desktop:justify-between desktop:gap-8">
          <div>
            <h2 className="text-heading">Per lesson</h2>
            <p
              className="mt-1.5 text-sm leading-relaxed text-text-secondary"
              data-testid="pricing-per-lesson-sub"
            >
              {leadFor(swimmerCount)}
            </p>
          </div>
          <div className="desktop:w-[540px] desktop:flex-none">
            <p id="size-picker-label" className="mb-2 text-sm font-bold text-heading">
              How many swimmers in the lesson?
            </p>
            <div
              role="radiogroup"
              aria-labelledby="size-picker-label"
              className="flex gap-1 rounded-button border border-border bg-surface-raised p-1"
            >
              {SWIMMER_COUNTS.map((count) => (
                <label
                  key={count}
                  className="relative flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-button px-1 text-center text-xs leading-tight font-bold text-text-secondary transition-[background-color,color,transform] duration-150 hover:text-heading active:scale-[0.97] has-[:checked]:bg-button-primary-background has-[:checked]:text-button-primary-text has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus-ring motion-reduce:transition-none motion-reduce:active:scale-100 tablet:text-sm"
                >
                  <input
                    type="radio"
                    name="swimmer-count"
                    value={count}
                    checked={count === swimmerCount}
                    onChange={() => setSwimmerCount(count)}
                    data-testid={`pricing-size-${count}`}
                    className="sr-only"
                  />
                  {SWIMMER_COUNT_LABEL[count]}
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="my-5 tablet:my-6">
          <LaneRope tone="muted" />
        </div>

        <div className="grid gap-3 tablet:grid-cols-3 tablet:gap-4">
          {DURATIONS.map((duration) => (
            <PriceTile key={duration} duration={duration} swimmerCount={swimmerCount} />
          ))}
        </div>
        {/* Keeps its height when empty, so the page does not jump between picks. */}
        <p className="mt-4 min-h-5 text-sm text-text-secondary" data-testid="pricing-note">
          {NOTE[swimmerCount]}
        </p>
      </section>

      <section>
        <h2 className="text-heading">Packages</h2>
        <p className="mt-2 max-w-[620px] leading-relaxed text-text-secondary">
          Prepay for lesson credit and save. Credit goes on your balance, every lesson draws from
          it, and it never expires.
        </p>
        <div className="mt-8 grid gap-6 tablet:grid-cols-2">
          <PackageCard tier="cannonball" name="Cannonball" swimmerCount={swimmerCount} />
          <PackageCard tier="deep_end" name="Deep End" swimmerCount={swimmerCount} isBestValue />
        </div>
      </section>
    </>
  );
}
