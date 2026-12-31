import Link from "next/link";

import BookLessonLink from "@/components/BookLessonLink";
import ContactBox from "@/components/ContactBox";
import PageHero from "@/components/PageHero";

import PriceOptions from "./PriceOptions";

const GOOD_TO_KNOW = [
  {
    title: "What’s a group lesson?",
    description:
      "Brothers and sisters from the same family, sharing one lesson. Swimmers from different families are never mixed. Lessons for 4 siblings require my approval.",
  },
  {
    title: "How does credit work?",
    description:
      "Add credit or buy a package, then book. Each lesson takes its price from your balance. Leftover credit never expires.",
  },
  {
    title: "Need to cancel?",
    description:
      "Cancel or reschedule from the app. The full price goes back to your balance. Please give as much notice as you can.",
  },
] as const;

interface PricingContentProps {
  isAuthenticatedParent: boolean;
}

export default function PricingContent({ isAuthenticatedParent }: PricingContentProps) {
  return (
    <main id="main" className="bg-background">
      <PageHero
        title="Simple, upfront pricing"
        description="I offer private lessons for kids, teens and adults, at your home pool or a nearby community pool. Pay per lesson, or save with a package. Siblings can share a lesson."
      >
        <div className="mt-7 flex flex-col items-center gap-3 tablet:flex-row tablet:gap-5">
          <BookLessonLink isAuthenticatedParent={isAuthenticatedParent} />
          <Link
            href="/lessons"
            className="inline-flex min-h-11 items-center font-bold text-text-on-section underline decoration-accent-on-section decoration-2 underline-offset-4"
          >
            Learn more about lessons
          </Link>
        </div>
      </PageHero>

      <div className="mx-auto flex max-w-content flex-col gap-14 px-page pt-6 pb-16 tablet:gap-[72px] tablet:pt-10 tablet:pb-20">
        <PriceOptions />

        <section>
          <h2 className="mb-5 text-heading">Good to know</h2>
          <div className="grid gap-7 tablet:grid-cols-3 tablet:gap-8">
            {GOOD_TO_KNOW.map((item) => (
              <div key={item.title} className="border-t-2 border-heading pt-4">
                <h3 className="font-body text-base font-bold text-heading">{item.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-text-secondary">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </section>

        <ContactBox
          heading="Questions about pricing?"
          isAuthenticatedParent={isAuthenticatedParent}
        />
      </div>
    </main>
  );
}
