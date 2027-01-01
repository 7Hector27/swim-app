import LogoutButton from "@/components/LogoutButton";
import ResendConfirmationButton from "@/components/ResendConfirmationButton";

interface ConfirmPendingContentProps {
  email: string;
}

const LINK_CLASSES =
  "inline-flex min-h-11 items-center px-1 font-bold text-link underline hover:text-link-hover cursor-pointer";

export default function ConfirmPendingContent({ email }: ConfirmPendingContentProps) {
  return (
    <main className="flex-1 flex items-center justify-center px-page py-16">
      <div className="w-full max-w-sm text-center flex flex-col gap-4">
        <h1 className="text-heading">Confirm your email</h1>
        <p className="text-text-secondary">
          We sent a confirmation link to{" "}
          <span className="font-semibold text-text [overflow-wrap:anywhere]">{email}</span>. Open
          it to turn on your account. If the link expired, send a new one.
        </p>
        <ResendConfirmationButton email={email} />
        <p className="text-sm text-text-secondary">
          Already confirmed?{" "}
          <a href="/dashboard" className={LINK_CLASSES}>
            Open your dashboard
          </a>
        </p>
        <div className="text-sm text-text-secondary">
          Wrong email? <LogoutButton className={LINK_CLASSES} /> and create your account again.
        </div>
      </div>
    </main>
  );
}
