import { formatWeekdayShort } from "./helpers";

interface DateTileProps {
  // A date with no time.
  date: string;
}

export default function DateTile({ date }: DateTileProps) {
  return (
    <div className="flex h-12 w-12 flex-none flex-col items-center justify-center rounded-xl bg-surface-soft text-heading">
      <span className="text-xs font-bold text-text-secondary uppercase">
        {formatWeekdayShort(date)}
      </span>
      <span className="text-base leading-tight font-bold">{Number(date.slice(8))}</span>
    </div>
  );
}
