import WaveDivider from "@/components/WaveDivider";

// Skeleton that mirrors the Overview lead block + two card shapes while
// the server is fetching. No spinner, per the v4 README. The skeleton is
// decorative; aria-hidden hides it from screen readers entirely.
export default function Loading() {
  return (
    <div aria-hidden="true" className="flex flex-col flex-1">
      {/* Navy header shape */}
      <section className="bg-section text-text-on-section">
        <div className="mx-auto max-w-content px-page pt-6 pb-8 tablet:pt-10 tablet:pb-10">
          <div className="h-5 w-24 rounded-md bg-divider-section opacity-60" />
          <div className="mt-4 flex items-center gap-4">
            <div className="w-16 h-16 rounded-[18px] bg-divider-section opacity-60" />
            <div className="flex flex-col gap-2">
              <div className="h-10 w-64 rounded-md bg-divider-section opacity-60" />
              <div className="h-4 w-40 rounded-md bg-divider-section opacity-40" />
            </div>
          </div>
        </div>
      </section>
      <WaveDivider from="section" to="background" />

      <main className="mx-auto max-w-content w-full px-page flex flex-col gap-7 pt-6 pb-24 tablet:pb-16">
        {/* Tab list shape */}
        <div
          className="flex w-full gap-1 p-1 rounded-full bg-surface-raised border border-border tablet:w-max"
        >
          {(["overview", "skills", "starts", "times"] as const).map((tab, index) => (
            <div
              key={tab}
              className={`h-11 flex-1 tablet:flex-none ${index === 0 ? "tablet:w-24" : "tablet:w-20"} rounded-full bg-surface-soft`}
            />
          ))}
        </div>

        {/* Lead block shape */}
        <div className="bg-section text-text-on-section rounded-media p-6 tablet:p-8">
          <div className="h-3 w-28 rounded-sm bg-divider-section opacity-70" />
          <div className="mt-3 h-16 w-48 rounded-md bg-divider-section opacity-60" />
          <div className="mt-3 h-4 w-56 rounded-md bg-divider-section opacity-40" />
          <div className="mt-5 h-8 w-full rounded-full bg-divider-section opacity-50" />
        </div>

        {/* Two follow-on cards */}
        <div className="bg-surface-raised border border-border rounded-card p-5 tablet:p-6">
          <div className="h-5 w-40 rounded-md bg-surface-soft" />
          <div className="mt-3 h-4 w-full rounded-md bg-surface-soft opacity-70" />
          <div className="mt-2 h-4 w-3/4 rounded-md bg-surface-soft opacity-50" />
        </div>
        <div className="bg-surface-raised border border-border rounded-card p-5 tablet:p-6">
          <div className="h-5 w-32 rounded-md bg-surface-soft" />
          <div className="mt-3 h-4 w-full rounded-md bg-surface-soft opacity-70" />
          <div className="mt-2 h-4 w-2/3 rounded-md bg-surface-soft opacity-50" />
        </div>
      </main>
    </div>
  );
}
