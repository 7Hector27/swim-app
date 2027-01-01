import { vi, describe, expect, it, beforeEach } from "vitest";

vi.mock("react", async (importOriginal) => {
  const original = await importOriginal<typeof import("react")>();
  return { ...original, cache: (fn: unknown) => fn };
});

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-page-path": "/dashboard/lessons?view=past" }),
}));
vi.mock("@/lib/api/me", () => ({ fetchMe: vi.fn() }));

import { redirect } from "next/navigation";
import type { Mock } from "vitest";
import { fetchMe } from "@/lib/api/me";
import { requireAuth } from "../lib/requireAuth";

const mockFetchMe = fetchMe as Mock;
const mockRedirect = redirect as unknown as Mock;

beforeEach(() => {
  vi.clearAllMocks();
  // next/navigation redirect throws in real Next.js; simulate that so execution stops.
  mockRedirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
});

describe("requireAuth", () => {
  it("on 401 clears the session and remembers the page", async () => {
    mockFetchMe.mockResolvedValue({ ok: false, status: 401 });
    await expect(requireAuth()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith(
      "/api/signout?reason=expired&returnTo=%2Fdashboard%2Flessons%3Fview%3Dpast",
    );
  });

  it("returns null on 403", async () => {
    mockFetchMe.mockResolvedValue({ ok: false, status: 403 });
    const result = await requireAuth();
    expect(result).toBeNull();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("redirects to /auth/confirm-pending on 403 email_not_confirmed", async () => {
    // Routes the API's 403 { error: "email_not_confirmed" } (requireUser
    // pre-hijacking guard) to the "Confirm your email" screen with the
    // resend button — never to /dashboard or /signin.
    mockFetchMe.mockResolvedValue({
      ok: false,
      status: 403,
      errorCode: "email_not_confirmed",
    });
    await expect(requireAuth()).rejects.toThrow("NEXT_REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/auth/confirm-pending");
  });

  it("returns profile and accessToken on 200", async () => {
    const profile = { email: "a@b.com", fullName: "Jane", phone: null, role: "parent" as const };
    mockFetchMe.mockResolvedValue({ ok: true, profile, accessToken: "tok-abc" });
    const result = await requireAuth();
    expect(result).toEqual({ profile, accessToken: "tok-abc" });
  });

  it("throws on unexpected error status", async () => {
    mockFetchMe.mockResolvedValue({ ok: false, status: 500 });
    await expect(requireAuth()).rejects.toThrow("Failed to load session (status 500)");
  });
});
