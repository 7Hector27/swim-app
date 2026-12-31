import type { ReactNode } from "react";

import styles from "./FaqAccordion.module.css";

export interface FaqAccordionItem {
  id: string;
  question: string;
  answer: ReactNode;
}

interface FaqAccordionProps {
  items: ReadonlyArray<FaqAccordionItem>;
  // Optional eyebrow slot the /faq page uses for its category id so the
  // category chips can anchor-scroll to the group. On the homepage it's
  // left undefined.
  containerId?: string;
}

export default function FaqAccordion({ items, containerId }: FaqAccordionProps) {
  return (
    <div
      id={containerId}
      className="border-t border-divider-section"
    >
      {items.map((item) => (
        <details
          key={item.id}
          className="group border-b border-divider-section"
        >
          <summary className="flex items-center justify-between gap-4 py-5 cursor-pointer list-none text-text-on-section font-semibold text-base select-none hover:text-accent-on-section transition-colors duration-150 [&::-webkit-details-marker]:hidden">
            {item.question}
            <ChevronIcon />
          </summary>
          {/* Linking to an id inside a closed <details> makes the browser open it. */}
          <div id={`faq-${item.id}`} className={`scroll-mt-36 pb-5 ${styles.content}`}>
            {item.answer}
          </div>
        </details>
      ))}
    </div>
  );
}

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
