import SwimmerAvatar from "@/components/SwimmerAvatar";

interface Props {
  names: string[];
  detailLine: string;
}

// Avatar, swimmer names, and a quiet line under them.
export default function SwimmerLine({ names, detailLine }: Props) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <SwimmerAvatar name={names[0] ?? ""} tone="cool" />
      <div className="min-w-0">
        <p className="text-base font-bold leading-snug text-heading">{names.join(", ")}</p>
        <p className="text-sm text-text-secondary">{detailLine}</p>
      </div>
    </div>
  );
}
