import { formatWeekdayShort } from "./helpers";

interface DateTileProps {
  // A date with no time.
  date: string;
  size?: "small" | "large";
}

const SIZES = {
  small: { tile: "h-12 w-12 rounded-xl", day: "text-base" },
  large: { tile: "h-16 w-16 rounded-card", day: "text-xl" },
};

export default function DateTile({ date, size = "small" }: DateTileProps) {
  const { tile, day } = SIZES[size];
  return (
    <div
      className={`${tile} flex flex-none flex-col items-center justify-center bg-surface-soft text-heading`}
    >
      <span className="text-xs font-bold text-text-secondary uppercase">
        {formatWeekdayShort(date)}
      </span>
      <span className={`${day} leading-tight font-bold`}>{Number(date.slice(8))}</span>
    </div>
  );
}
