import type { MeetResultClosestCut } from "@swim-app/shared";

import { eventName } from "@/lib/swimLabels";

import { toCutLabel } from "./helpers";
import HighlightCard from "./HighlightCard";

interface ClosestToCutCardProps {
  swims: MeetResultClosestCut[];
}

export default function ClosestToCutCard({ swims }: ClosestToCutCardProps) {
  if (swims.length === 0) return null;

  return (
    <HighlightCard
      title="Closest to a cut"
      description="Worth a focus before the next meet."
      rows={swims.map((swim) => ({
        key: swim.swimmerId,
        name: `${swim.firstName} ${swim.lastName}`,
        event: eventName(swim),
        value: toCutLabel(swim.secondsAway, swim.cutName),
      }))}
    />
  );
}
