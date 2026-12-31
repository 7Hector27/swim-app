import {
  LENGTHS_ALLOWED_BY_GROUP,
  SWIMMER_COUNTS,
  priceForLesson,
  type LessonDurationMinutes,
} from "@swim-app/shared";

import { formatPrice } from "@/lib/formatPrice";
import { SWIMMER_COUNT_LABEL } from "@/lib/swimmerCountLabels";

const DURATIONS: readonly LessonDurationMinutes[] = [30, 45, 60];

export default function LessonPriceTable() {
  return (
    <div className="rounded-card border border-border bg-surface-raised px-4 py-2 tablet:px-7">
      <table className="w-full table-fixed border-collapse text-right">
        <caption className="sr-only">Price per lesson by group size and lesson length</caption>
        <thead>
          <tr>
            <th scope="col" className="w-[30%] text-left tablet:w-[34%]">
              <span className="sr-only">Swimmers</span>
            </th>
            {DURATIONS.map((duration) => (
              <th
                key={duration}
                scope="col"
                className="h-14 pl-2 font-heading font-semibold text-heading tablet:text-xl"
              >
                {duration} min
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {SWIMMER_COUNTS.map((count) => (
            <tr key={count} className="border-t border-border">
              <th
                scope="row"
                className="h-14 text-left text-sm font-bold text-heading tablet:text-base"
              >
                {SWIMMER_COUNT_LABEL[count]}
                {count === 4 && "*"}
              </th>
              {DURATIONS.map((duration) =>
                LENGTHS_ALLOWED_BY_GROUP[count].includes(duration) ? (
                  <td
                    key={duration}
                    className="pl-2 font-bold text-heading tabular-nums tablet:text-xl"
                  >
                    {formatPrice(priceForLesson(duration, count))}
                  </td>
                ) : (
                  <td key={duration} className="pl-2 text-xs text-text-secondary tablet:text-sm">
                    Not offered
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
