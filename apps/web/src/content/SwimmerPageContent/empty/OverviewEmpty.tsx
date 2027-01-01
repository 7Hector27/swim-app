import Link from "next/link";
import styles from "../SwimmerPageContent.module.css";

interface OverviewEmptyProps {
  swimmerId: string;
  swimmerFirstName: string;
  // False for viewers, who can't book.
  canBook: boolean;
  // "Thu, Jan 28" when a lesson is already booked.
  nextLessonLabel: string | null;
  // Null when the lessons couldn't load, so nothing is claimed about them.
  hasHadLesson: boolean | null;
}

const BUTTON = `${styles.press} mt-6 inline-flex items-center justify-center h-11 px-6 rounded-full bg-button-primary-background text-button-primary-text text-sm font-bold no-underline`;

export default function OverviewEmpty({
  swimmerId,
  swimmerFirstName,
  canBook,
  nextLessonLabel,
  hasHadLesson,
}: OverviewEmptyProps) {
  const needsBooking = nextLessonLabel === null && hasHadLesson === false;
  return (
    <div className={`${styles.rise} bg-surface-raised border border-border rounded-card p-7 tablet:p-9`}>
      <h2 className="m-0 font-heading text-2xl text-heading">
        {swimmerFirstName}&rsquo;s first evaluation is on its way.
      </h2>
      <ol className="mt-5 pl-5 list-decimal flex flex-col gap-3 text-text">
        {needsBooking && <li>Book a first lesson.</li>}
        {nextLessonLabel !== null && <li>The next lesson is on {nextLessonLabel}.</li>}
        <li>Your coach rates skills and starts.</li>
        <li>Progress shows up here after that session.</li>
      </ol>
      {nextLessonLabel !== null ? (
        <Link href="/dashboard/lessons" className={BUTTON}>
          See lessons
        </Link>
      ) : (
        canBook && (
          <Link href={`/dashboard/book?swimmer=${swimmerId}`} className={BUTTON}>
            {needsBooking ? `Book ${swimmerFirstName}\u2019s first lesson` : "Book a lesson"}
          </Link>
        )
      )}
    </div>
  );
}
