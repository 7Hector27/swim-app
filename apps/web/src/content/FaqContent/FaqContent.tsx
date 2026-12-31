import ContactBlock from "@/components/ContactBlock";
import FaqAccordion from "@/components/FaqAccordion";

import {
  faqAnchorFor,
  getFaqItemsByCategory,
} from "@/content/HomepageContent/faqItems";

import styles from "./FaqContent.module.css";

export default function FaqContent() {
  const groups = getFaqItemsByCategory();

  return (
    <main className={`${styles.pageSurface} bg-background text-text`}>
      <div className="mx-auto max-w-content px-page py-16 tablet:py-24">
        <div className="mx-auto max-w-3xl">
          <p className="text-eyebrow text-accent-on-section font-bold uppercase tracking-[0.08em]">
            FAQ
          </p>
          <h1 className="text-text-on-section mb-3">
            Frequently asked questions
          </h1>
          <p className="text-text-secondary-on-section leading-relaxed mb-8">
            Everything about lessons, pricing, progress and getting ready.
          </p>

          <nav
            aria-label="FAQ categories"
            className="flex flex-wrap gap-2 mb-10"
          >
            {groups.map(({ category }) => (
              <a
                key={category}
                href={`#${faqAnchorFor(category)}`}
                className="inline-flex items-center min-h-11 px-4 rounded-button border border-divider-section bg-card text-text-on-section text-sm font-semibold hover:border-accent-on-section transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]"
              >
                {category}
              </a>
            ))}
          </nav>

          <div className="flex flex-col gap-10">
            {groups.map(({ category, items }) => (
              <section
                key={category}
                id={faqAnchorFor(category)}
                className="scroll-mt-20"
              >
                <h2 className="text-text-on-section text-2xl mb-3">
                  {category}
                </h2>
                <FaqAccordion
                  items={items.map((item) => ({
                    id: item.id,
                    question: item.question,
                    answer: item.answer,
                  }))}
                />
              </section>
            ))}
          </div>

          <div className="mt-12">
            <ContactBlock prompt="Still have questions? Contact me." />
          </div>
        </div>
      </div>
    </main>
  );
}
