import type { LessonLocation } from "@swim-app/shared";

// The same words on the Account page and the Home pools page.
export const HOME_POOL_STATUS_LABELS: Record<LessonLocation["approvalStatus"], string> = {
  approved: "Approved",
  pending: "Waiting for Jason",
  rejected: "Not approved",
};

// The default pool first. The rest keep the order they came in, so editing a
// pool never moves it.
export function sortHomePools(pools: LessonLocation[]): LessonLocation[] {
  return [...pools].sort(
    (first, second) => Number(second.isDefaultHomePool) - Number(first.isDefaultHomePool),
  );
}
