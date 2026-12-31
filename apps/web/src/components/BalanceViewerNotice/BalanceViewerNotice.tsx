import Link from "next/link";

// Shown on the balance pages to household viewers. The API refuses them the
// balance too, so this only explains why there is nothing to see.
export default function BalanceViewerNotice() {
  return (
    <main id="main-content" className="flex-1 bg-background">
      <div className="mx-auto w-full max-w-[720px] px-page py-16 flex flex-col items-start gap-3">
        <h1 className="font-heading font-bold text-3xl text-heading">Balance</h1>
        <p className="text-base text-text-secondary">
          The balance is for household owners and managers. Ask the household owner if you need
          access.
        </p>
        <Link
          href="/account"
          className="mt-2 inline-flex items-center justify-center h-11 px-6 rounded-full border-2 border-button-outline text-button-outline font-bold text-sm transition-opacity duration-150 hover:opacity-80"
        >
          Back to account
        </Link>
      </div>
    </main>
  );
}
