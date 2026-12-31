import Link from "next/link";

import ScrollReveal from "@/components/ScrollReveal";

const steps = [
  {
    numeral: "1",
    title: "Create an account",
    description:
      "Sign up and manage everything in one place. Parents handle lessons for their kids. Adults can sign up and book for themselves.",
  },
  {
    numeral: "2",
    title: "Add your swimmers",
    description:
      "Add yourself, or as many swimmers as you need.",
  },
  {
    numeral: "3",
    title: "Book a private lesson",
    description:
      "Pick an open time on my schedule. Lessons are private: just you, your swimmer, or siblings together.",
  },
];

export default function HowItWorksSection() {
  return (
    <section id="lessons" className="scroll-mt-16 bg-background">
      <div className="mx-auto max-w-content px-page py-16 tablet:py-24">
        <h2 className="text-heading mb-10 tablet:mb-14">
          How lessons work
        </h2>

        <div className="grid gap-10 tablet:grid-cols-3 tablet:gap-8">
          {steps.map((step, index) => (
            <ScrollReveal key={step.numeral} delay={index * 60}>
              <div className="flex flex-col gap-4">
                <span
                  className="font-heading font-bold text-5xl leading-none tracking-[0.01em] text-accent"
                  aria-hidden="true"
                >
                  {step.numeral}
                </span>
                <h3 className="text-text text-lg font-bold font-body">
                  {step.title}
                </h3>
                <p className="text-text-secondary text-sm leading-relaxed">
                  {step.description}
                </p>
              </div>
            </ScrollReveal>
          ))}
        </div>

        <Link
          href="/lessons"
          className="mt-8 inline-flex min-h-11 items-center font-bold text-link transition-colors duration-150 hover:text-link-hover"
        >
          Learn more about lessons
        </Link>
      </div>
    </section>
  );
}
