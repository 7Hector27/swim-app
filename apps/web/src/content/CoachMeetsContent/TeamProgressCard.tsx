import type {
  CoachTimesBoardResponse,
  TimesBoardRange,
} from "@swim-app/shared";

import FilterSelect from "@/components/FilterSelect";

interface TeamProgressCardProps {
  summary: CoachTimesBoardResponse["summary"];
  range: TimesBoardRange;
  onRangeChange: (range: string) => void;
}

const RANGE_OPTIONS: { value: TimesBoardRange; label: string }[] = [
  { value: "30d", label: "Last 30 days" },
  { value: "3m", label: "Last 3 months" },
  { value: "12m", label: "Last 12 months" },
  { value: "all", label: "All time" },
];

export default function TeamProgressCard({
  summary,
  range,
  onRangeChange,
}: TeamProgressCardProps) {
  const { newCuts, withinOneSecondCount, mostRecentMeetPbs } = summary;
  const swimmers = (count: number) => (count === 1 ? "swimmer" : "swimmers");
  const stats = [
    {
      count: newCuts.cutCount,
      label:
        newCuts.cutCount === 0
          ? "new cuts"
          : `new ${newCuts.cutCount === 1 ? "cut" : "cuts"} across ${newCuts.swimmerCount} ${swimmers(newCuts.swimmerCount)}`,
    },
    {
      count: withinOneSecondCount,
      label: `${swimmers(withinOneSecondCount)} within 1 second of a cut`,
    },
    {
      count: mostRecentMeetPbs?.pbCount ?? 0,
      label:
        mostRecentMeetPbs === null
          ? "PBs, no meets with times yet"
          : `${mostRecentMeetPbs.pbCount === 1 ? "PB" : "PBs"} at ${mostRecentMeetPbs.meetName}`,
    },
  ];

  return (
    <section
      aria-labelledby="team-progress-heading"
      className="rounded-card border border-border bg-surface-raised px-4 pt-3 pb-4 tablet:px-6 tablet:pt-4 tablet:pb-5"
    >
      <div className="flex items-center justify-between gap-3">
        <h2
          id="team-progress-heading"
          className="font-body text-sm font-bold text-text"
        >
          Team progress
        </h2>
        <FilterSelect
          label="Team progress range"
          shape="fitted"
          value={range}
          options={RANGE_OPTIONS}
          onChange={onRangeChange}
        />
      </div>
      <ul className="mt-2 grid grid-cols-3 divide-x divide-border">
        {stats.map((stat, index) => (
          <li
            key={index}
            className="px-3 first:pl-0 last:pr-0 tablet:px-6 tablet:first:pl-0"
          >
            <p className="font-heading text-2xl font-semibold text-heading tabular-nums tablet:text-3xl">
              {stat.count}
            </p>
            <p className="mt-1 text-xs break-words text-text-secondary tablet:text-sm">
              {stat.label}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
