import LaneRope from "@/components/LaneRope";

const STEPS = [
  {
    title: "Book online",
    description:
      "Pick a time, a lesson length and your pool. Any new pool needs my approval before the first lesson there.",
  },
  {
    title: "I come to you",
    description:
      "Lessons are at your home pool or a nearby community pool in the Irvine area. No pool? Ask and I'll suggest a nearby option.",
  },
  {
    title: "Your goal sets the plan",
    description:
      "Water safety, learning to swim, a cleaner stroke, team tryouts or masters racing. I build each lesson around where you or your swimmer are today.",
  },
  {
    title: "You see the progress",
    description:
      "I rate every skill from 1 to 5 and update the ratings after each evaluation, so you always know what's mastered and what's next.",
  },
] as const;

export default function LessonSteps() {
  return (
    <ol className="grid tablet:grid-cols-4">
      {STEPS.map((step, index) => (
        <li
          key={step.title}
          className="flex gap-4 border-t border-border py-5 first:border-t-0 tablet:flex-col tablet:border-t-0 tablet:py-0"
        >
          <div className="flex flex-none items-center gap-2">
            <span
              aria-hidden="true"
              className="flex size-11 flex-none items-center justify-center self-start rounded-full bg-section font-heading text-xl font-semibold text-text-on-section tablet:size-[52px]"
            >
              {index + 1}
            </span>
            {index < STEPS.length - 1 && (
              <div className="mr-2 hidden min-w-0 flex-1 tablet:block">
                <LaneRope />
              </div>
            )}
          </div>
          <div className="tablet:pr-7">
            <h3 className="font-body text-base font-bold text-heading">{step.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-text-secondary">
              {step.description}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
