import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSafeReturnTo } from "@swim-app/shared";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // getClaims() validates the JWT locally but cannot refresh an expired token.
  // getUser() makes the network call that triggers Supabase's token rotation,
  // which is the only reason this middleware exists.
  const { data: userData } = await supabase.auth.getUser();

  // Redirect logged-in users away from /login and /signup here rather than
  // inside the page's server render. If the page handled it, the shared
  // root-layout segment in the Router Cache would be reused on the redirect
  // and the nav would stay stale. Redirecting from middleware forces Next.js
  // to fetch a fresh request for /dashboard, including a fresh root layout.
  if (userData.user) {
    const path = request.nextUrl.pathname;
    if (path === "/login" || path === "/signup") {
      const returnToRaw = request.nextUrl.searchParams.get("returnTo");
      const siteUrl = process.env.NEXT_PUBLIC_SITE_URL!;
      const destination =
        returnToRaw && isSafeReturnTo(returnToRaw, siteUrl) ? returnToRaw : "/dashboard";
      const target = new URL(destination, request.url);
      // getUser() may have refreshed the Supabase cookies into supabaseResponse
      // via the setAll closure above. Carry those forward on the redirect so a
      // rotated session isn't silently dropped when the browser follows the 307.
      const redirectResponse = NextResponse.redirect(target);
      supabaseResponse.cookies.getAll().forEach((cookie) => {
        redirectResponse.cookies.set(cookie);
      });
      return redirectResponse;
    }
  }

  return supabaseResponse;
}
