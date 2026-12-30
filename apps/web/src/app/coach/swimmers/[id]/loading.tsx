import Skeleton from "@/components/Skeleton";
import WaveDivider from "@/components/WaveDivider";

export default function Loading() {
  return (
    <div className="flex flex-1 flex-col">
      <section className="bg-section text-text-on-section">
        <div className="mx-auto flex max-w-content flex-col gap-5 px-page pt-14 pb-4 tablet:pt-16">
          <Skeleton className="h-10 w-72 opacity-20" />
          <Skeleton className="h-5 w-56 opacity-20" />
          <Skeleton className="h-12 w-52 rounded-button opacity-20" />
        </div>
      </section>
      <WaveDivider from="section" to="background" />
      <main className="mx-auto flex w-full max-w-content flex-col gap-7 px-page pt-2 pb-16">
        <Skeleton className="h-[54px] max-w-[720px] rounded-full" />
        <Skeleton className="h-56 rounded-card" />
        <Skeleton className="h-40 rounded-card" />
      </main>
    </div>
  );
}
