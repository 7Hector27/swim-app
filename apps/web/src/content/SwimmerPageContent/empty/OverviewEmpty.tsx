import Link from "next/link";
import styles from "../SwimmerPageContent.module.css";

interface OverviewEmptyProps {
  swimmerFirstName: string;
  canBook: boolean;
}

export default function OverviewEmpty({ swimmerFirstName, canBook }: OverviewEmptyProps) {
  return (
    <div className={`${styles.rise} bg-surface-raised border border-border rounded-card p-7 tablet:p-9`}>
      <h2 className="m-0 font-heading text-2xl text-heading">
        {swimmerFirstName}&rsquo;s first evaluation is on its way.
      </h2>
      <ol className="mt-5 pl-5 list-decimal flex flex-col gap-3 text-text">
        <li>Book a first lesson.</li>
        <li>Your coach rates skills and starts.</li>
        <li>Progress shows up here after that session.</li>
      </ol>
      {canBook && (
        <Link
          href="/dashboard/book"
          className={`${styles.press} mt-6 inline-flex items-center justify-center h-11 px-6 rounded-full bg-button-primary-background text-button-primary-text text-sm font-bold no-underline`}
        >
          Book {swimmerFirstName}&rsquo;s first lesson
        </Link>
      )}
    </div>
  );
}
