import {
  hourlyRateCents,
  packagePrice,
  type PackageTier,
  type SwimmerCount,
} from "@swim-app/shared";

import { formatPrice } from "@/lib/formatPrice";

interface PackageCardProps {
  tier: PackageTier;
  name: string;
  swimmerCount: SwimmerCount;
  isBestValue?: boolean;
}

export default function PackageCard({
  tier,
  name,
  swimmerCount,
  isBestValue = false,
}: PackageCardProps) {
  const { priceCents, creditCents, bonusCents } = packagePrice(tier, swimmerCount);
  const hours = creditCents / hourlyRateCents(swimmerCount);
  const discountPercent = Math.round((bonusCents / creditCents) * 100);
  const lessonLabel = swimmerCount === 1 ? "private" : `${swimmerCount}-sibling`;

  return (
    <article
      data-testid={`pricing-package-${tier}-${swimmerCount}`}
      className={`relative rounded-card bg-surface-raised p-5 tablet:p-7 ${
        isBestValue ? "border-2 border-accent" : "border border-border"
      }`}
    >
      {isBestValue && (
        <span className="absolute -top-3 left-6 inline-flex items-center rounded-button bg-accent px-3 py-1 text-xs font-bold text-on-accent">
          Best value
        </span>
      )}
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xl text-heading">{name}</h3>
        <span className="flex-none rounded-button border border-accent/40 px-3 py-1 text-xs font-bold text-accent">
          {discountPercent}% off
        </span>
      </div>
      <p className="mt-3 font-heading text-4xl leading-tight font-semibold text-heading tabular-nums">
        {formatPrice(priceCents)}
      </p>
      <p className="text-text">
        Get <strong>{formatPrice(creditCents)}</strong> of lesson credit
      </p>

      <div aria-hidden="true" className="mt-5 flex h-3.5 gap-0.5 overflow-hidden rounded-button">
        <span className="bg-accent" style={{ width: `${100 - discountPercent}%` }} />
        <span className="flex-1 bg-medal-gold" />
      </div>
      <div className="mt-2 flex justify-between gap-3 text-sm text-text-secondary">
        <p>
          You pay <strong className="text-heading tabular-nums">{formatPrice(priceCents)}</strong>
        </p>
        <p>
          Free credit{" "}
          <strong className="text-heading tabular-nums">{formatPrice(bonusCents)}</strong>
        </p>
      </div>

      <ul className="mt-4 flex flex-col gap-2 border-t border-border pt-4 text-sm text-text">
        <li>
          About {hours} hours of {lessonLabel} lessons
        </li>
        <li>Use it for any lesson length</li>
      </ul>
    </article>
  );
}
