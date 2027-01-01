import ContactBlock from "@/components/ContactBlock";
import LogoutButton from "@/components/LogoutButton";

export default function AccountInactiveScreen() {
  return (
    <main className="flex-1 flex items-center justify-center px-page py-16">
      <div className="w-full max-w-md text-center flex flex-col items-center gap-6">
        <div className="flex flex-col gap-3">
          <h1 className="text-heading">Account not active</h1>
          <p className="text-text-secondary">
            This account isn&apos;t active. Contact Coach Jason if you think that&apos;s a mistake.
          </p>
        </div>
        <div className="[&_div]:justify-center">
          <ContactBlock />
        </div>
        <LogoutButton className="inline-flex items-center justify-center rounded-button bg-button-primary-background px-7 min-h-[52px] text-sm font-bold text-button-primary-text cursor-pointer transition-transform duration-200 active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]" />
      </div>
    </main>
  );
}
