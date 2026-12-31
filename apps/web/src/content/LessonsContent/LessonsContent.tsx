import Link from "next/link";

import { priceForLesson } from "@swim-app/shared";

import BookLessonLink from "@/components/BookLessonLink";
import ContactBox from "@/components/ContactBox";
import FaqAccordion from "@/components/FaqAccordion";
import FaqAgesAnswer from "@/components/FaqAgesAnswer";
import PageHero from "@/components/PageHero";
import WaveDivider from "@/components/WaveDivider";
import { getLessonsFaqItems } from "@/content/HomepageContent/faqItems";
import { formatPrice } from "@/lib/formatPrice";

import LessonPriceTable from "./LessonPriceTable";
import LessonSteps from "./LessonSteps";

const AT_A_GLANCE = [
  { label: "Where", value: "Your home pool or a nearby community pool in Irvine" },
  { label: "Lengths", value: "30, 45 or 60 minutes" },
  { label: "Who", value: "Ages 3 to 99, every level" },
  { label: "Price", value: `From ${formatPrice(priceForLesson(30, 1))} for a 30-minute lesson` },
];

const GEAR = ["Training swimsuit", "Goggles", "Kickboard", "Fins", "Towel"] as const;

const TEXT_LINK =
  "inline-flex min-h-11 items-center font-bold text-link transition-colors duration-150 hover:text-link-hover";

interface LessonsContentProps {
  isAuthenticatedParent: boolean;
}

function AtAGlance() {
  return (
    <div className="rounded-card border border-divider-section bg-card px-5 py-5 text-text-on-section tablet:px-6">
      <h2 className="font-body text-sm font-bold text-accent-on-section">At a glance</h2>
      <dl className="mt-1">
        {AT_A_GLANCE.map((row) => (
          <div
            key={row.label}
            className="grid grid-cols-[76px_1fr] items-baseline gap-3 border-t border-divider-section py-3 first:border-t-0 last:pb-0"
          >
            <dt className="text-sm text-text-secondary-on-section">{row.label}</dt>
            <dd className="font-bold">{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function LessonsContent({ isAuthenticatedParent }: LessonsContentProps) {
  const questions = getLessonsFaqItems().map((item) => ({
    id: item.id,
    question: item.question,
    answer: item.homepageAnswer ?? item.answer,
  }));

  return (
    <main id="main" className="bg-background">
      <PageHero
        title="Private swim lessons in Irvine"
        description="Just you, your swimmer, or siblings together, with my full attention for the whole lesson. I teach kids, teens and adults, from first splash to race day."
        aside={<AtAGlance />}
      >
        <div className="mt-7 flex flex-col gap-3 tablet:flex-row tablet:flex-wrap">
          <BookLessonLink isAuthenticatedParent={isAuthenticatedParent} />
          <Link
            href="/pricing"
            className="inline-flex h-[52px] w-full items-center justify-center rounded-button border-2 border-divider-section px-7 font-bold text-text-on-section transition-[transform,border-color] duration-150 hover:border-accent-on-section active:scale-[0.97] motion-reduce:transform-none tablet:w-auto"
          >
            See prices
          </Link>
        </div>
      </PageHero>

      <section className="mx-auto max-w-content px-page pt-6 pb-10 tablet:pt-10 tablet:pb-16">
        <h2 className="text-heading">How a lesson works</h2>
        <p className="mt-2 mb-4 leading-relaxed text-text-secondary tablet:mb-8">
          From booking to your first lap, here is what happens.
        </p>
        <LessonSteps />
      </section>

      <WaveDivider from="background" to="section" />
      <section className="bg-section text-text-on-section">
        <div className="mx-auto max-w-content px-page pt-6 pb-4">
          <h2 className="mb-3 text-text-on-section">Who I teach</h2>
          <FaqAgesAnswer />
        </div>
      </section>
      <WaveDivider from="section" to="background" />

      <div className="mx-auto flex max-w-content flex-col gap-14 px-page pt-6 pb-16 tablet:gap-[72px] tablet:pt-10 tablet:pb-20">
        <section>
          <h2 className="text-heading">Prices</h2>
          <p className="mt-2 mb-6 leading-relaxed text-text-secondary">
            Siblings share one lesson, and I never mix swimmers from different families.
          </p>
          <LessonPriceTable />
          <p className="mt-4 text-sm leading-relaxed text-text-secondary">
            Prices are per lesson, not per swimmer. Swimmers age 3 take 30-minute lessons.
            *Lessons for 4 siblings need my approval.
          </p>
          <Link href="/pricing" className={TEXT_LINK}>
            See packages and save 10% or 20%
          </Link>
        </section>

        <section>
          <h2 className="mb-6 text-heading">Common questions</h2>
          <FaqAccordion items={questions} onPage />
          <Link href="/faq" className={`mt-3 ${TEXT_LINK}`}>
            See all questions
          </Link>
        </section>

        <ContactBox
          heading="Ready to get in the water?"
          isAuthenticatedParent={isAuthenticatedParent}
        >
          <p className="text-sm text-text-secondary-on-section">What to bring</p>
          <ul className="flex flex-wrap gap-2">
            {GEAR.map((item) => (
              <li
                key={item}
                className="rounded-button border border-divider-section bg-card px-3.5 py-2 text-sm font-semibold text-text-on-section"
              >
                {item}
              </li>
            ))}
          </ul>
          {/* A plain link: client navigation would not open the answer. */}
          <a
            href="/faq#faq-bring"
            className="inline-flex min-h-11 items-center self-start text-sm font-semibold text-text-on-section underline decoration-accent-on-section underline-offset-4"
          >
            FAQ has the full list
          </a>
        </ContactBox>
      </div>
    </main>
  );
}
