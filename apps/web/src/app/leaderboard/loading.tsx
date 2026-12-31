export default function Loading() {
  return (
    <main aria-busy="true" className="flex-1 bg-section text-text-on-section">
      <div className="mx-auto flex max-w-content flex-col gap-8 px-page py-12 tablet:py-20">
        <p className="sr-only">Loading leaderboards</p>
        <div className="h-24 max-w-sm animate-pulse rounded-card bg-card text-text-on-section motion-reduce:animate-none" />
        <div className="grid gap-4 desktop:grid-cols-2 desktop:gap-6">
          <div className="h-96 animate-pulse rounded-card bg-card text-text-on-section motion-reduce:animate-none" />
          <div className="h-96 animate-pulse rounded-card bg-card text-text-on-section motion-reduce:animate-none" />
        </div>
      </div>
    </main>
  );
}
