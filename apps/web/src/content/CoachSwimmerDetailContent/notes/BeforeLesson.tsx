import type { TimelineFocus, TimelineNote } from "@swim-app/shared";

import { formatDayMonth, losAngelesDate } from "../helpers";
import { SwimmerIcon } from "../icons";

interface BeforeLessonProps {
  title: string;
  focus: TimelineFocus | undefined;
  lastNote: TimelineNote | undefined;
  hasFamily: boolean;
}

export default function BeforeLesson({ title, focus, lastNote, hasFamily }: BeforeLessonProps) {
  return (
    <section
      aria-label={title}
      className="rounded-card border border-divider-section bg-section p-5 text-text-on-section tablet:p-6"
    >
      <h2 className="font-heading text-lg text-text-on-section">{title}</h2>
      <div className="mt-3 grid gap-5 tablet:grid-cols-[minmax(0,3fr)_minmax(0,4fr)]">
        <div>
          <p className="text-sm text-text-secondary-on-section">Working on</p>
          <p className="font-heading text-2xl leading-tight font-bold break-words">
            {focus?.body ?? "No focus set yet"}
          </p>
          {focus !== undefined && (
            <p className="mt-2 flex items-center gap-1.5 text-sm text-text-secondary-on-section">
              <SwimmerIcon name="eye" size={14} />
              {hasFamily
                ? "The family sees this on their Progress page"
                : "A family will see this once they're linked"}
            </p>
          )}
        </div>
        <div className="border-t border-divider-section pt-5 tablet:border-t-0 tablet:border-l tablet:pt-0 tablet:pl-6">
          <p className="flex items-center gap-1.5 text-sm text-text-secondary-on-section">
            <SwimmerIcon name="lock" size={14} />
            {lastNote === undefined
              ? "Your last note"
              : `Your last note, ${formatDayMonth(losAngelesDate(lastNote.createdAt))}`}
          </p>
          {lastNote === undefined ? (
            <p className="mt-1 text-base text-text-secondary-on-section">No notes yet.</p>
          ) : (
            <p className="mt-1 line-clamp-4 font-heading text-lg leading-relaxed break-words whitespace-pre-line italic">
              {lastNote.body}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
