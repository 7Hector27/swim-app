import ContactBlock from "@/components/ContactBlock";

import { FAQ_ITEMS } from "./faqItems";
import styles from "./FaqSection.module.css";

function ChevronIcon() {
  return (
    <svg
      className={styles.chevron}
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5 7.5l5 5 5-5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function FaqSection() {
  return (
    <section id="faq" className="scroll-mt-16 bg-section text-text-on-section">
      <div className="mx-auto max-w-content px-page py-16 tablet:py-24">
        <div className="flex flex-col gap-0 tablet:flex-row tablet:gap-16">
          {/* Sticky heading column */}
          <div className="flex flex-col gap-3 mb-10 tablet:mb-0 tablet:w-72 tablet:sticky tablet:top-24 tablet:self-start">
            <p className="text-eyebrow text-accent-on-section font-bold uppercase tracking-[0.08em]">
              FAQ
            </p>
            <h2 className="text-text-on-section">
              Frequently asked questions
            </h2>
          </div>

          {/* Accordion column */}
          <div className="flex-1">
            <div className="border-t border-divider-section">
              {FAQ_ITEMS.map((faq, index) => (
                <details key={index} className="group border-b border-divider-section">
                  <summary className="flex items-center justify-between gap-4 py-5 cursor-pointer list-none text-text-on-section font-semibold text-base select-none hover:text-accent-on-section transition-colors duration-150 [&::-webkit-details-marker]:hidden">
                    {faq.question}
                    <ChevronIcon />
                  </summary>
                  <div className={`pb-5 ${styles.content}`}>
                    {faq.answer}
                  </div>
                </details>
              ))}
            </div>
            <div className="mt-8">
              <ContactBlock
                variant="on-section"
                prompt="Still have questions? Contact Coach Jason."
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
