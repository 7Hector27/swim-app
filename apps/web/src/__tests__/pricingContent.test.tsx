// Guards that the public pricing page keeps every rate, package number
// and copy state in lockstep with the shared pricing source of truth.
// Prices are always compared against priceForLesson / packagePrice so a
// change in the shared rate card surfaces here first, not in production
// after a parent notices a mismatch with the FAQ.

import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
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
    expect(screen.getByTestId("pricing-size-1")).toBeChecked();
    expect(screen.getByTestId("pricing-size-2")).not.toBeChecked();
  });

  it("shows the signed-out Book CTA pointing at /signup when siteLinks.booking is null", () => {
    render(<PricingContent isAuthenticatedParent={false} />);
    const links = screen.getAllByRole("link", { name: /^Book a lesson/ });
    expect(links).toHaveLength(2);
    // When siteLinks.booking is null the fallback is /signup.
    for (const link of links) expect(link).toHaveAttribute("href", "/signup");
  });

  it("shows the authenticated Book CTA pointing at /dashboard/book", () => {
    render(<PricingContent isAuthenticatedParent={true} />);
    const links = screen.getAllByRole("link", { name: "Book a lesson" });
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toHaveAttribute("href", "/dashboard/book");
  });

  it("closes with the contact box", () => {
    render(<PricingContent isAuthenticatedParent={false} />);
    const box = screen.getByRole("heading", { name: "Questions about pricing?" }).closest("section");
    expect(within(box!).getByText("Contact me.")).toBeInTheDocument();
  });

  it("shows no prices above the picker", () => {
    render(<PricingContent isAuthenticatedParent={false} />);
    const topSection = screen.getByRole("heading", { level: 1 }).closest("section");
    expect(topSection?.textContent).not.toMatch(/\$/);
  });

  it("offers the group sizes as one radio group with a visible question", () => {
    render(<PricingContent isAuthenticatedParent={false} />);
    const group = screen.getByRole("radiogroup", { name: "How many swimmers in the lesson?" });
    const radios = within(group).getAllByRole("radio");
    expect(radios).toHaveLength(4);
    // Arrow keys only move between radios that share a name.
    expect(new Set(radios.map((radio) => radio.getAttribute("name"))).size).toBe(1);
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

describe("PricingContent — note and captions per group size", () => {
  it.each([
    [1, "Swimmers age 3 take 30-minute lessons.", "per lesson"],
    [2, "", "per lesson, both swimmers"],
    [3, "", "per lesson, all 3 swimmers"],
    [4, "Lessons for 4 siblings require my approval.", "per lesson, all 4 swimmers"],
  ] as const)("%s swimmers", async (size, note, caption) => {
    render(<PricingContent isAuthenticatedParent={false} />);
    await pickSize(size);
    expect(screen.getByTestId("pricing-note").textContent).toBe(note);
    const tile = screen.getByTestId(`pricing-rate-${size}-60`);
    expect(within(tile).getByText(caption)).toBeInTheDocument();
    expect(screen.queryAllByText("Needs my approval")).toHaveLength(size === 4 ? 1 : 0);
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
      expect(card).toHaveTextContent(`Free credit ${formatPrice(result.bonusCents)}`);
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
      expect(card).toHaveTextContent(`Free credit ${formatPrice(result.bonusCents)}`);
      expect(card).toHaveTextContent("20% off");
      expect(card).toHaveTextContent("About 20 hours");
      expect(card).toHaveTextContent("Best value");
    });
  }
});
