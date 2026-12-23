import {
  hourlyRateCents,
  priceForLesson,
  SWIMMER_COUNTS,
  type SwimmerCount,
} from "@swim-app/shared";

// Display rows for the FAQ sibling pricing table. Values come straight
// from the shared rate card so pricing has one source of truth across
// the site. Per-swimmer is hourly / count; it only divides cleanly for
// some counts and the FAQ frames the hourly value as authoritative.
export interface FaqPricingRow {
  swimmerCount: SwimmerCount;
  label: string;
  hourlyCents: number;
  perPersonCents: number;
}

const ROW_LABEL: Record<SwimmerCount, string> = {
  1: "1 swimmer",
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
  };
});

// Headline numbers used in FAQ prose. Derived from the shared rate card
// so there is no duplicated math anywhere in the web app.
export const PRIVATE_HOURLY_CENTS = hourlyRateCents(1);
export const LESSON_30_MIN_CENTS = priceForLesson(30, 1);
export const LESSON_45_MIN_CENTS = priceForLesson(45, 1);
export const LESSON_60_MIN_CENTS = priceForLesson(60, 1);
