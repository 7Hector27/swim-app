// Unit tests for the password-reset surface:
//   - POST /auth/forgot-password: enumeration-safe response + limiter order.
//   - POST /auth/change-password: id-mismatch guard between Supabase's
//     auth user id and the caller's profile id.
//   - POST /auth/notify-password-changed: per-profile rate limit.
//
// Everything is mocked so these can run alongside the rest of the unit
// suite without hitting Supabase or Postgres.

import { vi, describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import pino from "pino";

const {
  mockGetUser,
  mockDbSelect,
  mockDbTransaction,
  mockResetPasswordForEmail,
  mockReauthSignIn,
  mockReauthSignOut,
  mockAdminUpdateUserById,
  mockEnqueuePasswordChangedEmail,
  mockSendLessonEmailOutboxRow,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockDbSelect: vi.fn(),
  mockDbTransaction: vi.fn(),
  mockResetPasswordForEmail: vi.fn(),
  mockReauthSignIn: vi.fn(),
  mockReauthSignOut: vi.fn(),
  mockAdminUpdateUserById: vi.fn(),
  mockEnqueuePasswordChangedEmail: vi.fn(),
  mockSendLessonEmailOutboxRow: vi.fn(),
}));

// Module-level Supabase client — used by requireUser.getUser AND by
// /auth/forgot-password's resetPasswordForEmail call.
vi.mock("../lib/supabase", () => ({
  supabase: {
    auth: {
      getUser: mockGetUser,
      resetPasswordForEmail: mockResetPasswordForEmail,
    },
  },
}));

// Admin client — used by /auth/change-password to update the password.
vi.mock("../lib/supabaseAdmin", () => ({
  supabaseAdmin: {
    auth: { admin: { updateUserById: mockAdminUpdateUserById } },
  },
}));

// Change-password re-authenticates via a throwaway client created by
// @supabase/supabase-js. Mock createClient so that call returns our
// stubs instead of the real SDK.
vi.mock("@supabase/supabase-js", async () => {
  const actual = await vi.importActual<typeof import("@supabase/supabase-js")>(
    "@supabase/supabase-js",
  );
  return {
    ...actual,
    createClient: vi.fn(() => ({
      auth: {
        signInWithPassword: mockReauthSignIn,
        signOut: mockReauthSignOut,
      },
    })),
  };
});

// The notify route commits an outbox row inside a transaction. We never
// need the row — just a resolved promise from inside the tx callback.
vi.mock("../db/client", () => ({
  db: {
    select: mockDbSelect,
    transaction: mockDbTransaction,
  },
}));

// Short-circuit the actual email outbox / sender calls. The route only
// inspects the returned id.
vi.mock("../services/emails/passwordChangedOutbox", () => ({
  enqueuePasswordChangedEmail: mockEnqueuePasswordChangedEmail,
}));

vi.mock("../services/emails/sender", () => ({
  sendLessonEmailOutboxRow: mockSendLessonEmailOutboxRow,
}));

import { createApp } from "../app";

const logger = pino({ level: "silent" });
const app = createApp(logger);

const PROFILE_ID = "11111111-1111-1111-1111-111111111111";
const OTHER_AUTH_USER_ID = "22222222-2222-2222-2222-222222222222";

const baseProfile = {
  id: PROFILE_ID,
  role: "parent" as const,
  fullName: "Test User",
  phone: null,
  ageAttestedAt: new Date(),
  disabledAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function authAs(profileId: string): void {
  mockGetUser.mockResolvedValue({
    data: {
      user: {
        id: profileId,
        email: "parent@example.com",
        email_confirmed_at: "2026-10-26T17:00:00.000Z",
      },
    },
    error: null,
  });
  mockDbSelect.mockImplementation(() => ({
    from: () => ({
      where: () => Promise.resolve([{ ...baseProfile, id: profileId }]),
    }),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mockReauthSignOut.mockResolvedValue({ error: null });
  // Keep the transaction call shape consistent; callers supply the body.
  mockDbTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      insert: () => ({ values: () => Promise.resolve(undefined) }),
    }),
  );
  mockEnqueuePasswordChangedEmail.mockResolvedValue("outbox-1");
});

// ── POST /auth/forgot-password ────────────────────────────────────────────────

describe("POST /auth/forgot-password", () => {
  it("returns the same 200 body whether Supabase reports success or an unknown-email error", async () => {
    // Enumeration-safe: Supabase's resetPasswordForEmail returns an error
    // when the email isn't registered, but the route must swallow it so
    // the client can't distinguish real accounts from probes.
    mockResetPasswordForEmail.mockResolvedValueOnce({ error: null });
    const existing = await request(app)
      .post("/auth/forgot-password")
      .send({ email: "known@example.com" });

    mockResetPasswordForEmail.mockResolvedValueOnce({
      error: { code: "user_not_found", status: 400, message: "User not found" },
    });
    const unknown = await request(app)
      .post("/auth/forgot-password")
      .send({ email: "stranger@example.com" });

    expect(existing.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(existing.body).toEqual(unknown.body);
    expect(existing.body).toEqual({
      ok: true,
      message: "If there's an account for that email, we've sent a reset link.",
    });
  });

  it("runs validate() before the limiter — a missing-email body returns 422, never 429, even after many attempts", async () => {
    // The limiter keys on body.email and must only consume a bucket entry
    // when the body parses. Flood the endpoint with missing-email requests;
    // every response must be 422 (never 429, never a Supabase call).
    for (let index = 0; index < 20; index++) {
      const res = await request(app).post("/auth/forgot-password").send({});
      expect(res.status).toBe(422);
    }

    expect(mockResetPasswordForEmail).not.toHaveBeenCalled();
  });
});

// ── POST /auth/change-password — id-mismatch guard ──────────────────────────

describe("POST /auth/change-password", () => {
  it("returns 500 change_password_id_mismatch when Supabase reports a user id different from the caller's profile id", async () => {
    // Defense in depth: on_auth_user_created mirrors auth.users.id into
    // profiles.id so the two should match forever. If they ever diverge
    // (a repointed profile, a test env that bypasses the trigger) the
    // admin API would silently rewrite the WRONG user's password —
    // short-circuit before that mutation.
    authAs(PROFILE_ID);
    mockReauthSignIn.mockResolvedValue({
      data: {
        user: {
          id: OTHER_AUTH_USER_ID,
          email: "parent@example.com",
          email_confirmed_at: "2026-10-26T17:00:00.000Z",
        },
      },
      error: null,
    });

    const res = await request(app)
      .post("/auth/change-password")
      .set("Authorization", "Bearer token")
      .send({ currentPassword: "any-password", newPassword: "newpass1234" });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "change_password_id_mismatch" });
    // Never reach the admin update — the guard must fire before any mutation.
    expect(mockAdminUpdateUserById).not.toHaveBeenCalled();
  });
});

// ── POST /auth/notify-password-changed — per-profile rate limit ──────────────

describe("POST /auth/notify-password-changed limiter", () => {
  it("returns 429 on the 6th call per profile within the window", async () => {
    // The limiter is 5/hour per profile. Walk up to the cap and confirm
    // the 6th is blocked with the standard 429 shape. The profile id is
    // held stable so every request keys to the same bucket. A different
    // profile id is used below to keep this test isolated from the
    // per-profile shared store that lives across the file.
    const limiterProfileId = "33333333-3333-3333-3333-333333333333";
    authAs(limiterProfileId);

    for (let index = 0; index < 5; index++) {
      const res = await request(app)
        .post("/auth/notify-password-changed")
        .set("Authorization", "Bearer token")
        .send();
      expect(res.status).toBe(204);
    }

    const blocked = await request(app)
      .post("/auth/notify-password-changed")
      .set("Authorization", "Bearer token")
      .send();

    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: "Too many requests, please try again later",
    });
  });
});
