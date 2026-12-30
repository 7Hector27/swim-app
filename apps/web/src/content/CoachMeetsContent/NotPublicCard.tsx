import { useState } from "react";
import {
  MIN_SWIMMERS_PER_EVENT_LIST,
  type NotPublicList,
} from "@swim-app/shared";

import { groupKey, listTitle } from "@/lib/leaderboardLabels";
import { courseShort } from "@/lib/swimLabels";

interface NotPublicCardProps {
  // Closest to going public first.
  lists: NotPublicList[];
}

const FIRST_SHOWN = 5;

function listLabel(list: NotPublicList): string {
  const title = listTitle(list.boardId, list);
  return list.course === "scy"
    ? title
    : `${title}, ${courseShort(list.course)}`;
}

export default function NotPublicCard({ lists }: NotPublicCardProps) {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? lists : lists.slice(0, FIRST_SHOWN);

  return (
    <section className="grid gap-4 rounded-card border border-border bg-surface-raised p-5 tablet:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] tablet:gap-10 tablet:p-7">
      <div>
        <h2 className="text-xl text-heading">Not public yet</h2>
        <p className="mt-1 text-sm text-text-secondary">
          A list goes public once {MIN_SWIMMERS_PER_EVENT_LIST} opted-in
          swimmers have a time. Only you see these.
        </p>
      </div>
      <div>
        <ul className="divide-y divide-border">
          {shown.map((list) => (
            <li
              key={`${list.boardId}|${list.course}|${groupKey(list.group)}|${list.eventDistance}|${list.eventStroke}`}
              className="flex min-h-14 items-center justify-between gap-4 py-3"
            >
              <span className="text-sm font-bold text-text">
                {listLabel(list)}
              </span>
              <span className="flex flex-none items-center gap-2 text-xs text-text-secondary">
                <span aria-hidden="true" className="flex gap-1">
                  {Array.from(
                    { length: MIN_SWIMMERS_PER_EVENT_LIST },
                    (_, index) => (
                      <span
                        key={index}
                        className={`h-2.5 w-2.5 rounded-full ${
                          index < list.swimmerCount
                            ? "bg-accent"
                            : "bg-surface-soft"
                        }`}
                      />
                    ),
                  )}
                </span>
                {list.swimmerCount} of {MIN_SWIMMERS_PER_EVENT_LIST} swimmers
              </span>
            </li>
          ))}
        </ul>
        {lists.length > FIRST_SHOWN && (
          <button
            type="button"
            onClick={() => setShowAll((current) => !current)}
            className="mt-2 min-h-11 text-sm font-bold text-link"
          >
            {showAll ? "Show fewer" : `Show all ${lists.length}`}
          </button>
        )}
      </div>
    </section>
  );
}
