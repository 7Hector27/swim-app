import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSafeReturnTo } from "@swim-app/shared";

import { PAGE_PATH_HEADER } from "../sessionExpired";

// Everything under these needs a signed-in user.
const PRIVATE_PATHS = ["/dashboard", "/coach", "/account", "/household"];

function isPrivatePath(path: string): boolean {
  return PRIVATE_PATHS.some(
    (privatePath) => path === privatePath || path.startsWith(`${privatePath}/`),
  );
}

export async function updateSession(request: NextRequest) {
  // Always set here, so a value sent by the browser is never trusted.
  request.headers.set(PAGE_PATH_HEADER, `${request.nextUrl.pathname}${request.nextUrl.search}`);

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
  const { data: userData, error: userError } = await supabase.auth.getUser();

  // getUser() may have changed the Supabase cookies in supabaseResponse via the
  // setAll closure above. Carry them onto the redirect so a rotated or cleared
  // session isn't silently dropped when the browser follows the 307.
  function redirectTo(target: URL): NextResponse {
    const redirectResponse = NextResponse.redirect(target);
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      redirectResponse.cookies.set(cookie);
    });
    return redirectResponse;
  }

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
      return redirectTo(target);
    }
  }

  // Signed-out visitors log in first, then land on the page they asked for.
  // Only page loads: a form post handles its own expired session. An unreachable
  // auth server doesn't mean signed out, so that falls through to the page.
  const { pathname, search } = request.nextUrl;
  if (
    !userData.user &&
    userError?.name !== "AuthRetryableFetchError" &&
    request.method === "GET" &&
    isPrivatePath(pathname)
  ) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("returnTo", `${pathname}${search}`);
    return redirectTo(loginUrl);
  }

  return supabaseResponse;
}
