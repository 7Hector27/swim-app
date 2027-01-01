import { isSafeReturnTo } from "@swim-app/shared";

// Where the link in a confirmation email lands. The email template adds
// "&token_hash=..." to this address, so it must already contain a "?".
// Without one the link is broken.
export function confirmEmailUrl(siteUrl: string, returnTo?: string): string {
  const base = `${siteUrl}/auth/confirm`;
  return returnTo && isSafeReturnTo(returnTo, siteUrl)
    ? `${base}?returnTo=${encodeURIComponent(returnTo)}`
    : `${base}?`;
}
