import type { TimesBoardNextCut } from "@swim-app/shared";

interface CutTrackProps {
  cutName: string | null;
  nextCut: TimesBoardNextCut;
}

const CHIP =
  "flex-none min-w-11 rounded-full px-2 py-1 text-center text-xs font-bold whitespace-nowrap";

// How far a best time is from the cut it has to the next one.
export default function CutTrack({ cutName, nextCut }: CutTrackProps) {
  // The knob is centered on the end of the bar, so the track is inset by half
  // its width to keep it clear of the chips.
  const position = `${nextCut.progressPercent}%`;

  return (
    <div className="flex items-center gap-2">
      <span className={`${CHIP} bg-surface-soft text-text`}>
        {cutName ?? "No cut"}
      </span>
      <span
        aria-hidden="true"
        className="relative mx-1.5 h-1.5 min-w-10 flex-1 rounded-full bg-surface-soft"
      >
        <span
          className="absolute inset-y-0 left-0 rounded-full bg-accent"
          style={{ width: position }}
        />
        <span
          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-accent bg-surface-raised"
          style={{ left: position }}
        />
      </span>
      <span className={`${CHIP} bg-cut-background text-cut-text`}>
        {nextCut.name}
      </span>
    </div>
  );
}
