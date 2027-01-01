"use client";

import { SESSION_EXPIRED_MESSAGE, signInHref } from "@/lib/sessionExpired";

interface SessionErrorTextProps {
  message: string;
  // Where to come back to after signing in. The current page when left out.
  returnPath?: string;
}

// The text inside an error line. When the error is an ended session, it adds
// a link to sign in and come back.
export default function SessionErrorText({ message, returnPath }: SessionErrorTextProps) {
  if (message !== SESSION_EXPIRED_MESSAGE) return <>{message}</>;

  // These errors only appear after a button press, so the address is known.
  const target =
    returnPath ??
    (typeof window === "undefined"
      ? "/dashboard"
      : `${window.location.pathname}${window.location.search}`);

  return (
    <>
      {message}{" "}
      {/* A plain link, so the next page loads fresh without the old session. */}
      <a
        href={signInHref(target)}
        className="inline-flex min-h-11 items-center px-1 font-bold underline"
      >
        Sign in
      </a>
    </>
  );
}
