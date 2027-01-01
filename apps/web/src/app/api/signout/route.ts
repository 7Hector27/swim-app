import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import { isSafeReturnTo } from "@swim-app/shared";

import { publicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  // Clears this browser's stale session, never the user's other devices.
  await supabase.auth.signOut({ scope: "local" });

  const loginUrl = new URL("/login", request.url);
  const { searchParams } = request.nextUrl;
  const returnTo = searchParams.get("returnTo");
  if (returnTo !== null && isSafeReturnTo(returnTo, publicEnv.siteUrl)) {
    loginUrl.searchParams.set("returnTo", returnTo);
  }
  if (searchParams.get("reason") === "expired") {
    loginUrl.searchParams.set("notice", "session-expired");
  }
  return NextResponse.redirect(loginUrl);
}
