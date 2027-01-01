import { isSafeReturnTo } from "@swim-app/shared";

const DEFAULT_PATH = "/dashboard";

// Where to go after the policy page. `next` comes from the address, so
// anything off this site, or the policy page itself, is dropped.
export function policyReturnPath(next: unknown, siteUrl: string): string {
  if (typeof next !== "string" || !isSafeReturnTo(next, siteUrl)) return DEFAULT_PATH;
  const isPolicyPage = new URL(next, siteUrl).pathname.replace(/\/+$/, "") === "/policy-updated";
  return isPolicyPage ? DEFAULT_PATH : next;
}
