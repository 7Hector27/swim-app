// Shown when a parent presses a button after their sign-in ended. Screens that
// show it with SessionErrorText also get a "Sign in" link.
export const SESSION_EXPIRED_MESSAGE = "Session expired. Please sign in again.";

// The request header where the middleware puts the page's own address. Server
// code can't read the address any other way.
export const PAGE_PATH_HEADER = "x-page-path";

export function signInHref(returnPath: string): string {
  return `/login?returnTo=${encodeURIComponent(returnPath)}`;
}
