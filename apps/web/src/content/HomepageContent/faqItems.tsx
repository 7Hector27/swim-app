import type { ReactNode } from "react";

import FaqAgesAnswer from "@/components/FaqAgesAnswer";
import { formatPrice } from "@/lib/formatPrice";
import { siteLinks } from "@/lib/siteLinks";

import FaqAgesChips from "./FaqAgesChips";
import FaqLengthsGrid from "./FaqLengthsGrid";
import FaqPricingTable from "./FaqPricingTable";
import {
  LESSON_30_MIN_CENTS,
  LESSON_45_MIN_CENTS,
  LESSON_60_MIN_CENTS,
  PRIVATE_HOURLY_CENTS,
} from "./faqPricing";

export const FAQ_CATEGORIES = [
  "Lessons",
  "Pricing and payment",
  "Progress",
  "Getting ready",
  "Safety",
] as const;

export type FaqCategory = (typeof FAQ_CATEGORIES)[number];

export interface FaqItem {
  id: string;
  category: FaqCategory;
  question: string;
  // Rendered on /faq.
  answer: ReactNode;
  // Items with onHomepage: true are rendered in the homepage section.
  onHomepage?: boolean;
  // Alternate short answer used on the homepage when the item appears
  // there. Falls back to `answer` when absent.
  homepageAnswer?: ReactNode;
}

const txt = "text-text-secondary-on-section leading-relaxed text-sm";

const accentLink =
  "text-accent-on-section font-semibold hover:underline transition-colors duration-150";

export const FAQ_ITEMS: FaqItem[] = [
  // ─── Lessons ────────────────────────────────────────────────────────────
  {
    id: "location",
    category: "Lessons",
    question: "Where are lessons held?",
    onHomepage: true,
    answer: (
      <p className={txt}>
        At your home pool or a nearby community pool anywhere in the Irvine area.
        I come to you. No pool? Ask and I&rsquo;ll suggest a nearby option.
      </p>
    ),
  },
  {
    id: "when",
    category: "Lessons",
    question: "When do you teach?",
    answer: (
      <p className={txt}>
        Weekday afternoons and evenings. Open times are always live on the{" "}
        <a
          href={siteLinks.booking ?? "/signup"}
          className={accentLink}
        >
          booking page
        </a>
        .
      </p>
    ),
  },
  {
    id: "length",
    category: "Lessons",
    question: "How long is a lesson?",
    // Grid is inside the /faq answer only. "How long is a lesson?" is
    // not in HOMEPAGE_FAQ_ORDER, so the grid stays off the homepage
    // without needing a homepageAnswer override.
    answer: (
      <div className="flex flex-col gap-4">
        <p className={txt}>
          30, 45 or 60 minutes. One swimmer can book any length. 2 siblings
          book 45 or 60. 3 or 4 siblings book 60. Swimmers age 3 take 30-minute
          lessons.
        </p>
        <FaqLengthsGrid />
      </div>
    ),
  },
  {
    id: "group",
    category: "Lessons",
    question: "Do you teach group lessons?",
    // Pricing table lives in this answer; the lengths grid lives in the
    // "How long is a lesson?" answer. Group is not in HOMEPAGE_FAQ_ORDER,
    // so neither visual appears on the homepage.
    answer: (
      <div className="flex flex-col gap-4">
        <p className={txt}>
          Siblings only, sharing one lesson. I don&rsquo;t mix swimmers from
          different families.
        </p>
        <FaqPricingTable />
        <p className={txt}>
          For which lengths work at each size, see &ldquo;How long is a
          lesson?&rdquo; above.
        </p>
      </div>
    ),
  },

  // ─── Pricing and payment ────────────────────────────────────────────────
  {
    id: "cost",
    category: "Pricing and payment",
    question: "How much do lessons cost?",
    onHomepage: true,
    answer: (
      <p className={txt}>
        One swimmer is {formatPrice(PRIVATE_HOURLY_CENTS)} an hour:{" "}
        {formatPrice(LESSON_30_MIN_CENTS)} for 30 minutes,{" "}
        {formatPrice(LESSON_45_MIN_CENTS)} for 45 and{" "}
        {formatPrice(LESSON_60_MIN_CENTS)} for 60. Siblings can share a lesson
        for less per swimmer, and two packages save you 10% or 20%.{" "}
        <a href="/pricing" className={accentLink}>
          See full pricing
        </a>
        .
      </p>
    ),
  },
  {
    id: "payment",
    category: "Pricing and payment",
    question: "How does payment work?",
    answer: (
      <p className={txt}>
        Pay by card in the app. Add credit or buy a package, and each lesson
        draws from your balance when you book. Credit never expires.
      </p>
    ),
  },
  {
    id: "cancellation",
    category: "Pricing and payment",
    question: "What's your cancellation policy?",
    onHomepage: true,
    answer: (
      <p className={txt}>
        It runs on the honor system. Life happens, and I won&rsquo;t penalize a
        family for an emergency or illness. All I ask is as much notice as you
        can give, so the slot can go to another swimmer. The full lesson price
        goes back to your balance.
      </p>
    ),
  },

  // ─── Progress ───────────────────────────────────────────────────────────
  {
    id: "ages",
    category: "Progress",
    question: "What ages and levels do you teach?",
    onHomepage: true,
    answer: <FaqAgesAnswer />,
    homepageAnswer: <FaqAgesChips />,
  },
  {
    id: "progress",
    category: "Progress",
    question: "How do you track progress?",
    onHomepage: true,
    answer: (
      <p className={txt}>
        I rate every skill from 1 to 5, Emerging to Mastery, across nine skill
        groups from water confidence to racing. Ratings update after each
        evaluation, so you always see what&rsquo;s mastered and what&rsquo;s
        next.
      </p>
    ),
  },

  // ─── Getting ready ──────────────────────────────────────────────────────
  {
    id: "bring",
    category: "Getting ready",
    question: "What should I bring?",
    answer: (
      <>
        <p className={txt}>
          A training swimsuit, goggles, a kickboard, fins and a towel. A swim
          cap if hair covers the eyes or mouth. A pull buoy is recommended.
        </p>
        <p className={`${txt} mt-3`}>
          Training suit rules:
        </p>
        <ul className={`${txt} list-disc list-outside ml-4 mt-1 flex flex-col gap-1`}>
          <li>
            Kids: jammers, briefs or a competitive one or two-piece. No board
            shorts or fashion suits.
          </li>
          <li>
            Adults: jammers, briefs, or a competitive one-piece or two-piece.
            No board shorts or fashion suits.
          </li>
        </ul>
        <p className={`${txt} mt-3`}>
          Loose suits create drag and hide the body position I&rsquo;m
          correcting.
        </p>
      </>
    ),
  },
];

// Homepage order is explicit because it doesn't match the /faq category
// grouping. Keeping it alongside FAQ_ITEMS means one source of truth: a
// test asserts every id here has onHomepage: true and the list stays in
// sync with the five items the homepage is supposed to show.
export const HOMEPAGE_FAQ_ORDER: ReadonlyArray<FaqItem["id"]> = [
  "cost",
  "location",
  "ages",
  "progress",
  "cancellation",
];

export function getHomepageFaqItems(): FaqItem[] {
  const byId = new Map(FAQ_ITEMS.map((item) => [item.id, item]));
  return HOMEPAGE_FAQ_ORDER.map((id) => {
    const item = byId.get(id);
    if (!item || !item.onHomepage) {
      throw new Error(`HOMEPAGE_FAQ_ORDER references missing or non-homepage item: ${id}`);
    }
    return item;
  });
}

// The four questions on /lessons, in order.
const LESSONS_FAQ_ORDER: ReadonlyArray<FaqItem["id"]> = ["location", "bring", "ages", "when"];

export function getLessonsFaqItems(): FaqItem[] {
  return LESSONS_FAQ_ORDER.map((id) => {
    const item = FAQ_ITEMS.find((candidate) => candidate.id === id);
    if (!item) throw new Error(`LESSONS_FAQ_ORDER references missing item: ${id}`);
    return item;
  });
}

export function getFaqItemsByCategory(): Array<{ category: FaqCategory; items: FaqItem[] }> {
  return FAQ_CATEGORIES.map((category) => ({
    category,
    items: FAQ_ITEMS.filter((item) => item.category === category),
  })).filter((group) => group.items.length > 0);
}

export function faqAnchorFor(category: FaqCategory): string {
  return `category-${category.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}
