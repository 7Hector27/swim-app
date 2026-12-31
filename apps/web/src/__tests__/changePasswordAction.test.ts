import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFetch, mockGetSession, mockSignIn, mockSignOut } = vi.hoisted(() => ({
  mockFetch: vi.fn(),
  mockGetSession: vi.fn(),
  mockSignIn: vi.fn(),
  mockSignOut: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: { getSession: mockGetSession, signInWithPassword: mockSignIn, signOut: mockSignOut },
  })),
}));

import { changePassword } from "@/content/AccountContent/changePasswordAction";

function buildForm(): FormData {
  const formData = new FormData();
  formData.set("currentPassword", "old-password");
  formData.set("newPassword", "new-password");
  formData.set("confirmPassword", "new-password");
  return formData;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", mockFetch);
  mockGetSession.mockResolvedValue({
    data: { session: { access_token: "token", user: { email: "parent@test.local" } } },
  });
  mockSignIn.mockResolvedValue({ error: null });
  mockSignOut.mockResolvedValue({ error: null });
});

describe("changePassword", () => {
  it("signs this device back in and signs the others out", async () => {
    mockFetch.mockResolvedValue({ status: 204 });
    const result = await changePassword({ status: "idle" }, buildForm());
    expect(result).toEqual({ status: "success", signedIn: true });
    expect(mockSignIn).toHaveBeenCalledWith({
      email: "parent@test.local",
      password: "new-password",
    });
    expect(mockSignOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it("says so when the change worked but signing back in failed", async () => {
    mockFetch.mockResolvedValue({ status: 204 });
    mockSignIn.mockResolvedValue({ error: new Error("offline") });
    const result = await changePassword({ status: "idle" }, buildForm());
    expect(result).toEqual({ status: "success", signedIn: false });
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it("leaves sessions alone when the current password is wrong", async () => {
    mockFetch.mockResolvedValue({ status: 403 });
    const result = await changePassword({ status: "idle" }, buildForm());
    expect(result.status).toBe("field_errors");
    expect(mockSignIn).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
  });
});
