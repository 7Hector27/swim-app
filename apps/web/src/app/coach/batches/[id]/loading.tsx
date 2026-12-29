import CoachPageHeader from "@/components/CoachPageHeader";
import Skeleton from "@/components/Skeleton";

export default function Loading() {
  return (
    <div className="flex flex-col flex-1 bg-background">
      <CoachPageHeader title="Lessons" meta="Loading…" />
      <main className="flex-1">
        <div className="relative z-[2] mx-auto -mt-14 flex max-w-content flex-col gap-3.5 px-page pb-20 tablet:-mt-24 tablet:gap-5 tablet:pb-32 desktop:-mt-28 desktop:flex-row desktop:items-start">
          <div className="min-w-0 desktop:flex-1">
            <Skeleton className="h-72 rounded-card" />
          </div>
          <div className="desktop:w-[360px] desktop:flex-shrink-0">
            <Skeleton className="h-64 rounded-card" />
          </div>
        </div>
      </main>
    </div>
  );
}
