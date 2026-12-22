import type { ReactNode } from "react";

import { formatDollars } from "@/lib/formatDollars";
import { siteLinks } from "@/lib/siteLinks";
import FaqLengthsGrid from "./FaqLengthsGrid";

import {
  FAQ_PRICING_ROWS,
  LESSON_30_MIN_CENTS,
  LESSON_45_MIN_CENTS,
  PACKAGE_10H_CREDIT_CENTS,
  PACKAGE_10H_PRICE_CENTS,
  PACKAGE_20H_CREDIT_CENTS,
  PACKAGE_20H_PRICE_CENTS,
  PRIVATE_HOURLY_CENTS,
} from "./faqPricing";

export type FaqItem = {
  question: string;
  answer: ReactNode;
};

const txt = "text-text-secondary-on-section leading-relaxed text-sm";

function PricingTable() {
  return (
    <div className="overflow-x-auto mt-3 mb-1 rounded-card border border-divider-section bg-card text-text-on-section">
      <table className="min-w-full text-sm text-text-on-section border-collapse">
        <caption className="text-left px-4 py-2 text-xs font-semibold text-text-secondary-on-section uppercase tracking-[0.06em] border-b border-divider-section">
          Family lesson pricing
        </caption>
        <thead>
          <tr className="border-b border-divider-section bg-section text-text-on-section">
            <th scope="col" className="px-4 py-2.5 text-left font-semibold whitespace-nowrap">
              Swimmers (same household)
            </th>
            <th scope="col" className="px-4 py-2.5 text-right font-semibold whitespace-nowrap">
              Per hour
            </th>
            <th scope="col" className="px-4 py-2.5 text-right font-semibold whitespace-nowrap">
              Each
            </th>
            <th scope="col" className="px-4 py-2.5 text-right font-semibold whitespace-nowrap">
              10 hours (−10%)
            </th>
            <th scope="col" className="px-4 py-2.5 text-right font-semibold whitespace-nowrap">
              20 hours (−20%)
            </th>
          </tr>
        </thead>
        <tbody>
          {FAQ_PRICING_ROWS.map((row) => (
            <tr key={row.label} className="border-b border-divider-section last:border-0">
              <td className="px-4 py-2.5 whitespace-nowrap">{row.label}</td>
              <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                {formatDollars(row.hourlyCents)}
              </td>
              <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                {formatDollars(row.perPersonCents)}
              </td>
              <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                {formatDollars(row.tenHourCents)}
              </td>
              <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                {formatDollars(row.twentyHourCents)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const FAQ_ITEMS: FaqItem[] = [
  {
    question: "Where are lessons held?",
    answer: (
      <p className={txt}>
        At your home or community pool anywhere in the Irvine area. Coach Jason comes to you. No
        pool? Ask and he&rsquo;ll suggest a nearby option.
      </p>
    ),
  },
  {
    question: "What days and times do you teach?",
    answer: (
      <p className={txt}>
        Tuesday through Friday, 4:00 pm to 8:00 pm.
        During the school year, lessons start at 4:30&nbsp;pm.
        In summer (June&nbsp;1 through ISL Championships in August) Coach Jason coaches the Stonegate
        Seahawks from 3:00 to 7:00&nbsp;pm, so lesson times move outside that window. No lessons on Mondays or
        weekends. Open times are always live on the{" "}
        <a
          href={siteLinks.booking ?? "/signup"}
          target="_blank"
          rel="noopener noreferrer"
          className="text-accent-on-section font-semibold hover:underline transition-colors duration-150"
        >
          booking page
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
        .
      </p>
    ),
  },
  {
    question: "How long is a lesson, and what does it cost?",
    answer: (
      <p className={txt}>
        Book 30, 45 or 60 minutes. Lessons are {formatDollars(PRIVATE_HOURLY_CENTS)}/hour for one
        swimmer, billed by the minute: {formatDollars(LESSON_30_MIN_CENTS)} for 30 minutes,{" "}
        {formatDollars(LESSON_45_MIN_CENTS)} for 45. Prices for 2 or more kids from the same
        household are in &ldquo;Do you teach group lessons?&rdquo; below. Two prepaid packages save
        you money and never expire: <strong>Cannonball</strong> (pay{" "}
        {formatDollars(PACKAGE_10H_PRICE_CENTS)}, get {formatDollars(PACKAGE_10H_CREDIT_CENTS)} of
        lesson credit, 10% off) and <strong>Deep End</strong> (pay{" "}
        {formatDollars(PACKAGE_20H_PRICE_CENTS)}, get {formatDollars(PACKAGE_20H_CREDIT_CENTS)} of
        lesson credit, 20% off). Credit never expires.{" "}
        <a
          href="/pricing"
          className="text-accent-on-section font-semibold hover:underline transition-colors duration-150"
        >
          See full pricing
        </a>
        .
      </p>
    ),
  },
  {
    question: "Which lesson lengths work for which group sizes?",
    answer: <FaqLengthsGrid />,
  },
  {
    question: "How does the balance work?",
    answer: (
      <p className={txt}>
        Everyone adds funds first. Each lesson draws from your balance at the price for the swimmers
        in it: one swimmer for a 30-minute lesson is {formatDollars(LESSON_30_MIN_CENTS)}, two
        siblings on the same booking is less per swimmer than booking them separately. Credit never
        expires, so anything extra stays on your balance for the next lesson.
      </p>
    ),
  },
  {
    question: "Do you teach group lessons?",
    answer: (
      <>
        <p className={txt}>
          Family lessons only: brothers and sisters from the same household, sharing one booking and
          one balance. Coach Jason doesn&rsquo;t mix swimmers from different families in one lesson.
        </p>
        <PricingTable />
        <p className={`${txt} mt-3`}>
          Want a friend to join? Book them their own private lesson right before or after yours.
        </p>
      </>
    ),
  },
  {
    question: "What ages and levels do you teach?",
    answer: (
      <p className={txt}>
        Coach Jason teaches swimmers ages 3 to 18, from first-timers to competitive and high school
        swimmers.
      </p>
    ),
  },
  {
    question: "How are skills rated?",
    answer: (
      <p className={txt}>
        Coach Jason rates every skill from 1 to 5: Emerging, Developing, Competent, Advanced and
        Mastery. Ratings update after each evaluation, so you always see what your swimmer has
        mastered and what&rsquo;s next.
      </p>
    ),
  },
  {
    question: "What skills does Coach Jason rate?",
    answer: (
      <p className={txt}>
        Coach Jason rates every swimmer across nine skill groups: water confidence, body position
        and balance, breathing, each of the four strokes (freestyle, backstroke, breaststroke,
        butterfly), starts and turns, and racing. Inside a stroke he rates the mechanics piece by
        piece. In freestyle that means catch, pull, kick, rotation, breath timing and finishing.
        Every skill gets its own 1 to 5 rating.
      </p>
    ),
  },
  {
    question: "What's your cancellation policy?",
    answer: (
      <p className={txt}>
        It runs on the honor system. Life happens, and Coach Jason won&rsquo;t penalize a family for
        an emergency or illness they couldn&rsquo;t avoid. All he asks is as much notice as you can give,
        so the slot can go to another swimmer. Cancelled lessons and no-shows go back to your
        balance in full.
      </p>
    ),
  },
  {
    question: "What does my swimmer need to bring?",
    answer: (
      <p className={txt}>
        Required: a training swimsuit, goggles, a kickboard, fins and a towel. A swim cap is required
        if hair is long enough to cover the eyes or mouth while swimming. Recommended: a pull buoy.
      </p>
    ),
  },
  {
    question: "What counts as a training swimsuit?",
    answer: (
      <>
        <ul className={`${txt} list-disc list-outside ml-4 flex flex-col gap-1`}>
          <li>Boys: jammers or briefs, no board shorts.</li>
          <li>Girls: a competitive one or two-piece, no fashion suits.</li>
        </ul>
        <p className={`${txt} mt-3`}>
          Loose suits create drag and hide the body position Coach Jason is correcting.
        </p>
      </>
    ),
  },
  {
    question: "How do I pay?",
    answer: (
      <p className={txt}>
        By card, right in the app. Add credit to your balance or buy a package from the balance
        page; lessons draw from your balance as you book them.
      </p>
    ),
  },
];
