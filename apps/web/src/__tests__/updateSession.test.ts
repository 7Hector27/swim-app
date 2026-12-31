// @vitest-environment node
//
// Unit tests for the Next.js middleware wrapper (updateSession).
//
// Scope:
//   - A logged-in user on /login or /signup gets a 307 redirect out of
//     the auth page. Everywhere else, the middleware falls through.
//   - When the request carries a ?returnTo=..., the redirect target
//     honors the safe-returnTo check (same-origin internal paths only;
//     anything attempting an external origin is dropped for /dashboard).
//   - If supabase.auth.getUser() rotated the session cookies (via the
//     cookies.setAll adapter), those cookies must land on the redirect
//     response too — otherwise the browser follows the 307 to /dashboard
//     with the OLD token and immediately bounces back to /login.

import { vi, describe, expect, it, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const { mockCreateServerClient } = vi.hoisted(() => ({
  mockCreateServerClient: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: mockCreateServerClient,
}));

import { updateSession } from "../lib/supabase/updateSession";

const SITE_URL = "http://localhost:3000";

type CookieToSet = { name: string; value: string; options: Record<string, unknown> };

// Register the cookies adapter and capture setAll so individual tests
// can simulate a session refresh writing rotated cookies.
function wireSupabaseStub(options?: {
  rotateCookies?: CookieToSet[];
  user?: { id: string } | null;
  error?: { name: string } | null;
}) {
  mockCreateServerClient.mockImplementation((_url, _key, config) => {
    const cookiesConfig = (config as { cookies: { setAll: (c: CookieToSet[]) => void } }).cookies;
    return {
      auth: {
        getUser: async () => {
          if (options?.rotateCookies && options.rotateCookies.length > 0) {
            cookiesConfig.setAll(options.rotateCookies);
          }
          return { data: { user: options?.user ?? null }, error: options?.error ?? null };
        },
      },
    };
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_SUPABASE_URL = SITE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "publishable-key";
  process.env.NEXT_PUBLIC_SITE_URL = SITE_URL;
});

describe("updateSession — logged-in redirect from /login and /signup", () => {
  it("redirects a logged-in user hitting /login to /dashboard", async () => {
    wireSupabaseStub({ user: { id: "user-1" } });

    const req = new NextRequest(`${SITE_URL}/login`);
    const res = await updateSession(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`${SITE_URL}/dashboard`);
  });

  it("redirects a logged-in user hitting /signup to /dashboard", async () => {
    wireSupabaseStub({ user: { id: "user-1" } });

    const req = new NextRequest(`${SITE_URL}/signup`);
    const res = await updateSession(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`${SITE_URL}/dashboard`);
  });

  it("does not redirect an anonymous user hitting /login", async () => {
    wireSupabaseStub({ user: null });

    const req = new NextRequest(`${SITE_URL}/login`);
    const res = await updateSession(req);

    // Not a 307 — the user sees the real login page.
    expect(res.status).not.toBe(307);
    expect(res.headers.get("location")).toBeNull();
  });

  it("does not redirect a logged-in user on an unrelated path", async () => {
    wireSupabaseStub({ user: { id: "user-1" } });

    const req = new NextRequest(`${SITE_URL}/dashboard`);
    const res = await updateSession(req);

    expect(res.status).not.toBe(307);
  });
});

describe("updateSession — returnTo safety", () => {
  it("honors a safe same-origin returnTo (/invite/abc) on redirect out of /login", async () => {
    wireSupabaseStub({ user: { id: "user-1" } });

    const req = new NextRequest(`${SITE_URL}/login?returnTo=%2Finvite%2Fabc`);
    const res = await updateSession(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`${SITE_URL}/invite/abc`);
  });

  it("ignores an unsafe cross-origin returnTo (https://evil.com) and falls back to /dashboard", async () => {
    wireSupabaseStub({ user: { id: "user-1" } });

    const req = new NextRequest(
      `${SITE_URL}/login?returnTo=${encodeURIComponent("https://evil.com")}`,
    );
    const res = await updateSession(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`${SITE_URL}/dashboard`);
  });

  it("ignores a protocol-relative returnTo (//evil.com) and falls back to /dashboard", async () => {
    wireSupabaseStub({ user: { id: "user-1" } });

    const req = new NextRequest(
      `${SITE_URL}/login?returnTo=${encodeURIComponent("//evil.com")}`,
    );
    const res = await updateSession(req);

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(`${SITE_URL}/dashboard`);
  });
});

describe("updateSession — rotated Supabase cookies survive the redirect", () => {
  it("carries cookies set by setAll during getUser() onto the 307 response", async () => {
    // getUser() may refresh the session and the setAll adapter writes
    // the new cookies into supabaseResponse. If the redirect didn't
    // copy them, the browser would follow the 307 with the stale token
    // and immediately bounce back to /login. Prove the adapter → redirect
    // hand-off keeps the rotated cookie intact.
    wireSupabaseStub({
      user: { id: "user-1" },
      rotateCookies: [
        {
          name: "sb-test-auth-token",
          value: "rotated-value",
          options: { httpOnly: true, path: "/" },
        },
      ],
    });

    const req = new NextRequest(`${SITE_URL}/login`);
    const res = await updateSession(req);

    expect(res.status).toBe(307);
    const rotated = res.cookies.get("sb-test-auth-token");
    expect(rotated?.value).toBe("rotated-value");
  });
});

describe("updateSession — signed-out visitors on private pages", () => {
  it.each([
    ["/dashboard", "/dashboard"],
    ["/coach/meets/meet-1?tab=times", "/coach/meets/meet-1?tab=times"],
    ["/account", "/account"],
    ["/household", "/household"],
  ])("sends %s to login and remembers it", async (path, returnTo) => {
    wireSupabaseStub({ user: null });
    const res = await updateSession(new NextRequest(`${SITE_URL}${path}`));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      `${SITE_URL}/login?returnTo=${encodeURIComponent(returnTo)}`,
    );
  });

  it.each(["/", "/pricing", "/coaching", "/invite/abc", "/api/signout"])(
    "leaves %s alone",
    async (path) => {
      wireSupabaseStub({ user: null });
      const res = await updateSession(new NextRequest(`${SITE_URL}${path}`));
      expect(res.headers.get("location")).toBeNull();
    },
  );

  it("doesn't redirect a form post, which handles its own expired session", async () => {
    wireSupabaseStub({ user: null });
    const res = await updateSession(new NextRequest(`${SITE_URL}/account`, { method: "POST" }));
    expect(res.headers.get("location")).toBeNull();
  });

  it("doesn't treat an unreachable auth server as signed out", async () => {
    wireSupabaseStub({ user: null, error: { name: "AuthRetryableFetchError" } });
    const res = await updateSession(new NextRequest(`${SITE_URL}/dashboard`));
    expect(res.headers.get("location")).toBeNull();
  });
});
