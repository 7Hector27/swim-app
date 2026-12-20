import {
  hourlyRateCents,
  packagePrice,
  priceForLesson,
  SWIMMER_COUNTS,
  type SwimmerCount,
} from "@swim-app/shared";

// Display data for the FAQ pricing table. All amounts are integer cents so
// they match the server's rate card exactly; formatting happens in the
// component. The per-person column is the hourly rate divided by the swimmer
// count. This value is only exact up to the cent for the swimmer counts
// whose rate divides cleanly — for 3 swimmers the FAQ copy already frames
// this as a per-hour price with the per-person value as context.
export interface FaqPricingRow {
  swimmerCount: SwimmerCount;
  label: string;
  hourlyCents: number;
  perPersonCents: number;
  tenHourCents: number;
  twentyHourCents: number;
}

const ROW_LABEL: Record<SwimmerCount, string> = {
  1: "1 \u00b7 Private",
  2: "2 siblings",
  3: "3 siblings",
  4: "4 siblings",
};

export const FAQ_PRICING_ROWS: FaqPricingRow[] = SWIMMER_COUNTS.map((count) => {
  const hourlyCents = hourlyRateCents(count);
  return {
    swimmerCount: count,
    label: ROW_LABEL[count],
    hourlyCents,
    perPersonCents: hourlyCents / count,
    tenHourCents: packagePrice("cannonball", count).priceCents,
    twentyHourCents: packagePrice("deep_end", count).priceCents,
  };
});

// Headline numbers used in the FAQ prose. All derived from the shared rate
// card so there is no duplicated math anywhere in the web app.
export const PRIVATE_HOURLY_CENTS = hourlyRateCents(1);
export const LESSON_30_MIN_CENTS = priceForLesson(30, 1);
export const LESSON_45_MIN_CENTS = priceForLesson(45, 1);
export const PACKAGE_10H_PRICE_CENTS = packagePrice("cannonball", 1).priceCents;
export const PACKAGE_10H_CREDIT_CENTS = packagePrice("cannonball", 1).creditCents;
export const PACKAGE_20H_PRICE_CENTS = packagePrice("deep_end", 1).priceCents;
export const PACKAGE_20H_CREDIT_CENTS = packagePrice("deep_end", 1).creditCents;
