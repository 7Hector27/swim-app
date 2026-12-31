import ContactBox from "@/components/ContactBox";
import FaqAccordion from "@/components/FaqAccordion";
import PageHero from "@/components/PageHero";
import { faqAnchorFor, getFaqItemsByCategory } from "@/content/HomepageContent/faqItems";

import TopicList from "./TopicList";

const GROUPS = getFaqItemsByCategory();

const TOPICS = GROUPS.map(({ category, items }) => ({
  anchor: faqAnchorFor(category),
  label: category,
  questionCount: items.length,
}));

interface FaqContentProps {
  isAuthenticatedParent: boolean;
}

export default function FaqContent({ isAuthenticatedParent }: FaqContentProps) {
  return (
    <main className="bg-background text-text">
      <PageHero
        title="Frequently asked questions"
        description="Everything about lessons, pricing, progress and getting ready."
      >
        <nav
          aria-label="FAQ topics"
          className="scrollbar-none -mx-[var(--page-padding)] mt-5 flex gap-2 overflow-x-auto px-page py-1.5 tablet:hidden"
        >
          {TOPICS.map((topic) => (
            <a
              key={topic.anchor}
              href={`#${topic.anchor}`}
              className="inline-flex min-h-11 flex-none items-center rounded-button border border-divider-section px-4 text-sm font-bold text-text-on-section transition-colors duration-150 hover:border-accent-on-section"
            >
              {topic.label}
            </a>
          ))}
        </nav>
      </PageHero>

      <div className="mx-auto flex max-w-content flex-col gap-14 px-page pt-6 pb-16 tablet:gap-[72px] tablet:pt-10 tablet:pb-20">
        <div className="grid gap-8 tablet:grid-cols-[200px_minmax(0,1fr)] desktop:grid-cols-[240px_minmax(0,1fr)] desktop:gap-14">
          <TopicList topics={TOPICS} />
          <div className="flex flex-col gap-10">
            {GROUPS.map(({ category, items }) => (
              <section key={category} id={faqAnchorFor(category)} className="scroll-mt-20">
                <h2 className="mb-3 text-heading">{category}</h2>
                <FaqAccordion
                  items={items.map((item) => ({
                    id: item.id,
                    question: item.question,
                    answer: item.answer,
                  }))}
                  look="card"
                  onPage
                />
              </section>
            ))}
          </div>
        </div>

        <ContactBox
          heading="Still have questions?"
          isAuthenticatedParent={isAuthenticatedParent}
        />
      </div>
    </main>
  );
}
