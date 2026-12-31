import Link from "next/link";

import ContactBlock from "@/components/ContactBlock";
import FaqAccordion from "@/components/FaqAccordion";

import { getHomepageFaqItems } from "./faqItems";

export default function FaqSection() {
  const items = getHomepageFaqItems().map((item) => ({
    id: item.id,
    question: item.question,
    answer: item.homepageAnswer ?? item.answer,
  }));

  return (
    <section id="faq" className="scroll-mt-16 bg-section text-text-on-section">
      <div className="mx-auto max-w-content px-page py-16 tablet:py-24">
        <div className="mx-auto max-w-3xl">
          <p className="text-eyebrow text-accent-on-section font-bold uppercase tracking-[0.08em]">
            FAQ
          </p>
          <h2 className="text-text-on-section mb-8">
            Frequently asked questions
          </h2>

          <FaqAccordion items={items} />

          <div className="mt-8 flex justify-start">
            <Link
              href="/faq"
              className="inline-flex items-center gap-2 h-11 px-5 rounded-button border border-text-on-section text-text-on-section text-sm font-semibold hover:bg-section-item-hover transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]"
            >
              See all questions
              <ArrowIcon />
            </Link>
          </div>

          <div className="mt-10">
            <ContactBlock prompt="Still have questions? Contact me." onDark />
          </div>
        </div>
      </div>
    </section>
  );
}

function ArrowIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14M13 5l7 7-7 7" />
    </svg>
  );
}
