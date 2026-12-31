import {
  LENGTHS_ALLOWED_BY_GROUP,
  priceForLesson,
  type LessonDurationMinutes,
  type SwimmerCount,
} from "@swim-app/shared";

import { formatPrice } from "@/lib/formatPrice";

const CAPTION: Record<SwimmerCount, string> = {
  1: "per lesson",
  2: "per lesson, both swimmers",
  3: "per lesson, all 3 swimmers",
  4: "per lesson, all 4 swimmers",
};

const TILE =
  "flex min-h-[84px] items-center justify-between gap-4 rounded-card border px-4 py-3 tablet:min-h-[172px] tablet:flex-col tablet:justify-center tablet:gap-2 tablet:text-center";

interface PriceTileProps {
  duration: LessonDurationMinutes;
  swimmerCount: SwimmerCount;
}

export default function PriceTile({ duration, swimmerCount }: PriceTileProps) {
  const testId = `pricing-rate-${swimmerCount}-${duration}`;

  if (!LENGTHS_ALLOWED_BY_GROUP[swimmerCount].includes(duration)) {
    return (
      <article
        data-testid={testId}
        className={`${TILE} border-dashed border-placeholder-border text-text-secondary`}
      >
        <p className="font-semibold">{duration} min</p>
        <p className="font-semibold">Not offered</p>
      </article>
    );
  }

  return (
    <article data-testid={testId} className={`${TILE} border-border bg-surface-raised`}>
      {/* One column on phones. On wider tiles the approval line drops below the price. */}
      <div className="tablet:contents">
        <p className="font-bold text-heading">{duration} min</p>
        {swimmerCount === 4 && (
          <p className="text-xs font-bold text-accent tablet:order-last">Needs my approval</p>
        )}
      </div>
      <div className="text-right tablet:text-center">
        <p className="font-heading text-3xl leading-none font-semibold text-heading tabular-nums tablet:text-4xl tablet:leading-none">
          {formatPrice(priceForLesson(duration, swimmerCount))}
        </p>
        <p className="mt-1.5 text-xs text-text-secondary tablet:text-sm">{CAPTION[swimmerCount]}</p>
      </div>
    </article>
  );
}
