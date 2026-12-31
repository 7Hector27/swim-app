import CoachPageHeader from "@/components/CoachPageHeader";
import Skeleton from "@/components/Skeleton";

export default function Loading() {
  return (
    <main aria-busy="true" className="flex-1 pb-tab-safe">
      <CoachPageHeader title="Meets" meta="Meets, times, cuts and leaderboards." />
      <div className="mx-auto flex max-w-content flex-col gap-6 px-page pt-4 pb-16 tablet:pb-24">
        <Skeleton className="h-12 w-80 max-w-full rounded-button" />
        <Skeleton className="h-36 w-full rounded-card" />
        <Skeleton className="h-96 w-full rounded-card" />
      </div>
    </main>
  );
}
