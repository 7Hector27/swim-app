// Guards that the public pricing page keeps every rate, package number
// and copy state in lockstep with the shared pricing source of truth.
// Prices are always compared against priceForLesson / packagePrice so a
// change in the shared rate card surfaces here first, not in production
// after a parent notices a mismatch with the FAQ.

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";

import {
  LENGTHS_ALLOWED_BY_GROUP,
  SWIMMER_COUNTS,
  hourlyRateCents,
  packagePrice,
  priceForLesson,
  type LessonDurationMinutes,
  type SwimmerCount,
} from "@swim-app/shared";

import PricingContent from "@/content/PricingContent/PricingContent";
import { formatPrice } from "@/lib/formatPrice";

const DURATIONS: readonly LessonDurationMinutes[] = [30, 45, 60];

function pickSize(size: SwimmerCount) {
  return userEvent.click(screen.getByTestId(`pricing-size-${size}`));
}

describe("PricingContent — defaults", () => {
  it("defaults to 1 swimmer", () => {
    render(<PricingContent isAuthenticatedParent={false} />);
    expect(screen.getByTestId("pricing-size-1")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("pricing-size-2")).toHaveAttribute("aria-pressed", "false");
  });

  it("shows the signed-out Book CTA pointing at /signup when siteLinks.booking is null", () => {
    render(<PricingContent isAuthenticatedParent={false} />);
    const link = screen.getByRole("link", { name: /^Book a lesson/ });
    // When siteLinks.booking is null the hero fallback is /signup.
    expect(link).toHaveAttribute("href", "/signup");
  });

  it("shows the authenticated Book CTA pointing at /dashboard/book", () => {
    render(<PricingContent isAuthenticatedParent={true} />);
    const link = screen.getByRole("link", { name: "Book a lesson" });
    expect(link).toHaveAttribute("href", "/dashboard/book");
  });
});

describe("PricingContent — per-lesson prices match the shared pricing", () => {
  for (const size of SWIMMER_COUNTS) {
    for (const duration of DURATIONS) {
      const allowed = LENGTHS_ALLOWED_BY_GROUP[size].includes(duration);
      if (allowed) {
        it(`${size}-swimmer ${duration}min cell shows ${formatPrice(priceForLesson(duration, size))}`, async () => {
          render(<PricingContent isAuthenticatedParent={false} />);
          if (size !== 1) await pickSize(size);
          const card = screen.getByTestId(`pricing-rate-${size}-${duration}`);
          expect(card).toHaveTextContent(formatPrice(priceForLesson(duration, size)));
          expect(card).toHaveTextContent("per lesson");
        });
      } else {
        it(`${size}-swimmer ${duration}min cell shows "Not offered"`, async () => {
          render(<PricingContent isAuthenticatedParent={false} />);
          if (size !== 1) await pickSize(size);
          const card = screen.getByTestId(`pricing-rate-${size}-${duration}`);
          expect(card).toHaveTextContent("Not offered");
          expect(card).not.toHaveTextContent("per lesson");
        });
      }
    }
  }
});

describe("PricingContent — per-swimmer subtitle for siblings", () => {
  it("1 swimmer: no per-swimmer math, uses the single-coach lead-in", async () => {
    render(<PricingContent isAuthenticatedParent={false} />);
    expect(screen.getByTestId("pricing-per-lesson-sub")).toHaveTextContent(
      "One swimmer, one coach.",
    );
  });

  for (const size of [2, 3, 4] as const) {
    it(`${size} siblings: subtitle includes ${formatPrice(hourlyRateCents(size) / size)} per swimmer for an hour`, async () => {
      render(<PricingContent isAuthenticatedParent={false} />);
      await pickSize(size);
      const expected = formatPrice(hourlyRateCents(size) / size);
      expect(screen.getByTestId("pricing-per-lesson-sub")).toHaveTextContent(
        `That's ${expected} per swimmer for an hour.`,
      );
    });
  }
});

describe("PricingContent — four-sibling approval note", () => {
  it("shows the Coach Jason approval note only when 4 siblings is selected", async () => {
    render(<PricingContent isAuthenticatedParent={false} />);
    expect(screen.queryByTestId("pricing-four-sibling-note")).toBeNull();

    for (const size of [1, 2, 3] as const) {
      await pickSize(size);
      expect(screen.queryByTestId("pricing-four-sibling-note")).toBeNull();
    }

    await pickSize(4);
    const note = screen.getByTestId("pricing-four-sibling-note");
    expect(note).toHaveTextContent(
      "Lessons for 4 siblings require Coach Jason\u2019s approval.",
    );

    // And it disappears on return to any other size.
    await pickSize(1);
    expect(screen.queryByTestId("pricing-four-sibling-note")).toBeNull();
  });
});

describe("PricingContent — package prices match the shared pricing", () => {
  for (const size of SWIMMER_COUNTS) {
    it(`${size}-swimmer Cannonball matches packagePrice("cannonball", ${size})`, async () => {
      render(<PricingContent isAuthenticatedParent={false} />);
      if (size !== 1) await pickSize(size);
      const result = packagePrice("cannonball", size);
      const card = screen.getByTestId(`pricing-package-cannonball-${size}`);
      expect(card).toHaveTextContent(formatPrice(result.priceCents));
      expect(card).toHaveTextContent(formatPrice(result.creditCents));
      expect(card).toHaveTextContent("10% off");
      expect(card).toHaveTextContent("About 10 hours");
    });

    it(`${size}-swimmer Deep End matches packagePrice("deep_end", ${size}) and carries the Best value badge`, async () => {
      render(<PricingContent isAuthenticatedParent={false} />);
      if (size !== 1) await pickSize(size);
      const result = packagePrice("deep_end", size);
      const card = screen.getByTestId(`pricing-package-deep_end-${size}`);
      expect(card).toHaveTextContent(formatPrice(result.priceCents));
      expect(card).toHaveTextContent(formatPrice(result.creditCents));
      expect(card).toHaveTextContent("20% off");
      expect(card).toHaveTextContent("About 20 hours");
      expect(card).toHaveTextContent("Best value");
    });
  }
});
