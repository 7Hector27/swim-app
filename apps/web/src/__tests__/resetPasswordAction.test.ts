// Server-action tests for /auth/reset-password's completeReset.
//
// Covers two parts of the flow that are easy to break and expensive to
// debug in prod:
//   1. verifyOtp rejecting (expired or already-used recovery token)
//      must surface as { status: "invalid_link" } so the page renders
//      the "link expired" copy — never a generic error.
//   2. A successful reset must call signOut({ scope: "global" }) so
//      every active session for that user (other browsers, desktop,
//      the recovery session itself) is revoked.

import { vi, describe, expect, it, beforeEach } from "vitest";

const {
  mockVerifyOtp,
  mockUpdateUser,
  mockSignOut,
  mockGetSession,
  mockRedirect,
  mockCookiesStore,
  mockFetch,
} = vi.hoisted(() => ({
  mockVerifyOtp: vi.fn(),
  mockUpdateUser: vi.fn(),
  mockSignOut: vi.fn(),
  mockGetSession: vi.fn(),
  mockRedirect: vi.fn(),
  mockCookiesStore: {
    getAll: vi.fn(),
    delete: vi.fn(),
  },
  mockFetch: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => mockCookiesStore),
}));

vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({
    auth: {
      verifyOtp: mockVerifyOtp,
      updateUser: mockUpdateUser,
      signOut: mockSignOut,
      getSession: mockGetSession,
    },
  }),
}));

import { completeReset } from "../content/ResetPasswordContent/actions";

function makeFormData(values: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) {
    form.append(key, value);
  }
  return form;
}

const VALID_PASSWORD = "newpass1234";
const GOOD_TOKEN = "good-token-hash";

beforeEach(() => {
  vi.clearAllMocks();
  // redirect() in real Next.js throws so execution halts after it runs.
  mockRedirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
  mockCookiesStore.getAll.mockReturnValue([]);
  mockSignOut.mockResolvedValue({ error: null });
  mockGetSession.mockResolvedValue({
    data: { session: { access_token: "recovery-token" } },
  });
  // The server action fire-and-forgets a POST to /auth/notify-password-changed.
  // Give it a resolved fetch so the awaited call doesn't dangle.
  globalThis.fetch = mockFetch as unknown as typeof fetch;
  mockFetch.mockResolvedValue(new Response(null, { status: 204 }));
});

describe("completeReset — expired / reused recovery link", () => {
  it("returns status 'invalid_link' when verifyOtp errors (expired or already-used token)", async () => {
    mockVerifyOtp.mockResolvedValue({ error: new Error("otp_expired") });

    const state = await completeReset(
      { status: "idle" },
      makeFormData({
        tokenHash: GOOD_TOKEN,
        newPassword: VALID_PASSWORD,
        confirmPassword: VALID_PASSWORD,
      }),
    );

    expect(state).toEqual({ status: "invalid_link" });
    // No password update, no sign-out, no redirect — the page flips to
    // the "link expired" copy and nothing else happens.
    expect(mockUpdateUser).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});

describe("completeReset — successful reset signs every session out", () => {
  it("calls signOut({ scope: 'global' }) after updateUser succeeds", async () => {
    mockVerifyOtp.mockResolvedValue({ error: null });
    mockUpdateUser.mockResolvedValue({ error: null });

    await expect(
      completeReset(
        { status: "idle" },
        makeFormData({
          tokenHash: GOOD_TOKEN,
          newPassword: VALID_PASSWORD,
          confirmPassword: VALID_PASSWORD,
        }),
      ),
    ).rejects.toThrow("NEXT_REDIRECT");

    // Global scope is the whole point — revokes the recovery session AND
    // every other active session (desktop, other browsers). A regression
    // to the default scope would leave stolen sessions alive after the
    // user resets their password.
    expect(mockSignOut).toHaveBeenCalledWith({ scope: "global" });
    expect(mockRedirect).toHaveBeenCalledWith("/login?notice=password-updated");
  });
});
