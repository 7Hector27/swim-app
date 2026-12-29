"use client";

import type { LessonLocation, PoolClosure, PoolClosureYearly } from "@swim-app/shared";

import CoachPoolsContent from "@/content/CoachPoolsContent";

interface Props {
  initialLocations: LessonLocation[];
  initialPoolClosures: PoolClosure[];
  initialYearlyClosures: PoolClosureYearly[];
  today: string;
  initialMaxFamilyPoolDriveMinutes: number;
  initialDriveTimeBufferMinutes: number;
  openAddPoolNonce?: number;
}

export default function PoolsTab(props: Props) {
  return <CoachPoolsContent {...props} />;
}
