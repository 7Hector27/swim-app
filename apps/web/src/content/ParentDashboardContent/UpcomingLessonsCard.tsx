import Link from "next/link";

import type { UpcomingLesson } from "@swim-app/shared";
import { BookLink } from "@/components/BookGate";
import LessonStatusBadge from "@/components/LessonStatusBadge";
import BatchModeBadge from "@/components/BatchModeBadge";

const LA = "America/Los_Angeles";

interface Props {
  lessons: UpcomingLesson[];
  total: number;
  canBook: boolean;
}

export default function UpcomingLessonsCard({ lessons, total, canBook }: Props) {
  if (lessons.length === 0) {
    return (
      <section>
        <h2 className="font-heading font-bold text-xl text-heading mb-2.5">Coming up</h2>
        <div className="rounded-card border border-border bg-surface-raised p-5 tablet:p-6">
          <div className="flex flex-col items-center gap-4 py-8 text-center">
            <p className="text-sm text-text-secondary">No upcoming lessons booked yet.</p>
            {canBook && (
              <BookLink
                href="/dashboard/book"
                className="inline-flex items-center justify-center rounded-full bg-button-primary-background text-button-primary-text font-bold text-sm px-5 h-11 transition-opacity hover:opacity-90"
              >
                Book a lesson
              </BookLink>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section>
      <div className="flex items-baseline justify-between mb-2.5">
        <h2 className="font-heading font-bold text-xl text-heading">Coming up</h2>
        {total > lessons.length && (
          <Link
            href="/dashboard/lessons"
            className="inline-flex items-center min-h-11 -my-3 text-sm font-bold text-link hover:text-link-hover transition-colors duration-150"
          >
            See all {total}
          </Link>
        )}
      </div>
      <div className="rounded-card border border-border bg-surface-raised overflow-hidden">
        {lessons.map((lesson, index) => (
          <LessonRow
            key={lesson.id}
            lesson={lesson}
            isLast={index === lessons.length - 1}
          />
        ))}
      </div>
    </section>
  );
}

function LessonRow({ lesson, isLast }: { lesson: UpcomingLesson; isLast: boolean }) {
  const startsAt = new Date(lesson.startsAt);
  const endsAt = new Date(startsAt.getTime() + lesson.durationMinutes * 60 * 1000);

  const dayLabel = new Intl.DateTimeFormat("en-US", { timeZone: LA, weekday: "short" })
    .format(startsAt)
    .toUpperCase();
  const dateLabel = new Intl.DateTimeFormat("en-US", { timeZone: LA, day: "numeric" }).format(
    startsAt,
  );

  const timeRange = formatTimeRange(startsAt, endsAt);
  const swimmerNames = lesson.swimmers.map((swimmer) => swimmer.firstName).join(", ");

  return (
    <Link
      href={`/dashboard/lessons/${lesson.id}`}
      className={`flex items-center gap-3.5 px-4 py-4 min-[1024px]:px-5 hover:bg-surface-soft transition-colors duration-150 ${
        isLast ? "" : "border-b border-border/60"
      }`}
    >
      <div
        className="flex-none w-[50px] h-[54px] rounded-[13px] bg-surface-soft flex flex-col items-center justify-center self-start"
        aria-hidden="true"
      >
        <span className="text-xs font-bold tracking-widest text-accent-on-soft">{dayLabel}</span>
        <span className="font-heading font-bold text-xl leading-none text-text">{dateLabel}</span>
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-base font-bold text-text">
          {timeRange}{" "}
          <span className="font-medium text-text-secondary">
            &middot; {lesson.durationMinutes} min
          </span>
        </p>
        <p className="mt-1 text-sm text-text-secondary">
          {swimmerNames && (
            <span className="font-semibold text-text">{swimmerNames}</span>
          )}
          {swimmerNames && " · "}
          {lesson.locationName}
        </p>
        <div className="mt-2 flex items-center gap-1.5 flex-wrap">
          <LessonStatusBadge status={lesson.status} viewer="parent" />
          <BatchModeBadge mode={lesson.batchMode} />
        </div>
      </div>

      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="flex-none text-text-secondary"
      >
        <path d="M9 6l6 6-6 6" />
      </svg>
    </Link>
  );
}

function formatTimeRange(start: Date, end: Date): string {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: LA,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const startParts = fmt.formatToParts(start);
  const endParts = fmt.formatToParts(end);
  const startPeriod = startParts.find((p) => p.type === "dayPeriod")?.value;
  const endPeriod = endParts.find((p) => p.type === "dayPeriod")?.value;
  const endStr = fmt.format(end);
  if (startPeriod !== undefined && startPeriod === endPeriod) {
    const startShort = startParts
      .filter((p) => p.type !== "dayPeriod")
      .map((p) => p.value)
      .join("")
      .trimEnd();
    return `${startShort} to ${endStr}`;
  }
  return `${fmt.format(start)} to ${endStr}`;
}
