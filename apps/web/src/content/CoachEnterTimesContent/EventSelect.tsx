import {
  DISTANCES_BY_COURSE,
  type Course,
  type SwimStroke,
} from "@swim-app/shared";

import { eventKeyOf, eventName } from "@/lib/swimLabels";

import type { SwimEvent } from "./eventRows";

interface EventSelectProps {
  course: Course;
  value: SwimEvent | null;
  // Events on the swimmer's other rows. They can't be picked twice.
  takenKeys: ReadonlySet<string>;
  onChange: (event: SwimEvent) => void;
}

const STROKES: { stroke: SwimStroke; label: string }[] = [
  { stroke: "free", label: "Freestyle" },
  { stroke: "back", label: "Backstroke" },
  { stroke: "breast", label: "Breaststroke" },
  { stroke: "fly", label: "Butterfly" },
  { stroke: "im", label: "IM" },
];

export default function EventSelect({
  course,
  value,
  takenKeys,
  onChange,
}: EventSelectProps) {
  function handleChange(key: string): void {
    const [distance, stroke] = key.split("|");
    onChange({
      eventDistance: Number(distance),
      eventStroke: stroke as SwimStroke,
    });
  }

  return (
    <span className="relative block w-full tablet:w-38">
      <select
        aria-label="Event"
        value={value === null ? "" : eventKeyOf(value)}
        onChange={(event) => handleChange(event.target.value)}
        className="h-12 w-full cursor-pointer appearance-none rounded-xl border border-border bg-background pr-9 pl-3.5 text-base font-bold text-text"
      >
        <option value="" disabled>
          Choose event
        </option>
        {STROKES.map(({ stroke, label }) => (
          <optgroup key={stroke} label={label}>
            {DISTANCES_BY_COURSE[course][stroke].map((eventDistance) => {
              const event = { eventDistance, eventStroke: stroke };
              const key = eventKeyOf(event);
              return (
                <option key={key} value={key} disabled={takenKeys.has(key)}>
                  {eventName(event)}
                </option>
              );
            })}
          </optgroup>
        ))}
      </select>
      <svg
        width="12"
        height="8"
        viewBox="0 0 12 8"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-text"
      >
        <path
          d="M1 1.5l5 5 5-5"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}
