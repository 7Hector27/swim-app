import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { PAGE_PATH_HEADER } from "./sessionExpired";

// For a session the API no longer accepts: clears it, then shows the login
// page with a reason, and comes back to the same page afterwards.
export async function endExpiredSession(): Promise<never> {
  const pagePath = (await headers()).get(PAGE_PATH_HEADER);
  const params = new URLSearchParams({ reason: "expired" });
  if (pagePath !== null) params.set("returnTo", pagePath);
  redirect(`/api/signout?${params}`);
}
