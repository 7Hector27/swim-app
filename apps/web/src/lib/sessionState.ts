import type { MeResult } from "@/lib/api/me";

// "none": signed out. "active": signed in. "inactive": signed in, but this
// account can't be used. "unavailable": signed in, but our server didn't answer.
export type SessionState = "none" | "active" | "inactive" | "unavailable";

// What the header should show. A server problem must not look like being
// signed out, and neither must an account that isn't active.
export function sessionStateFromMe(result: MeResult): SessionState {
  if (result.ok) return "active";
  if (result.status === 401) return "none";
  return result.status === 403 ? "inactive" : "unavailable";
}
