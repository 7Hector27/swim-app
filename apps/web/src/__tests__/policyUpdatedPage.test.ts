// `next` is attacker-controllable: a crafted link must never send a signed-in
// parent to another site.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/env", () => ({ publicEnv: { siteUrl: "http://localhost:3000" } }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getSession } }),
}));

import PolicyUpdatedPage from "../app/policy-updated/page";

const visit = (next?: string) =>
  PolicyUpdatedPage({ searchParams: Promise.resolve(next === undefined ? {} : { next }) });

afterEach(() => vi.unstubAllGlobals());

describe("signed in with nothing to accept", () => {
  beforeEach(() => {
    getSession.mockResolvedValue({ data: { session: { access_token: "token" } } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ missing: [] }) }));
  });

  it.each([
    ["/dashboard/book?length=30", "/dashboard/book?length=30"],
    ["https://evil.example", "/dashboard"],
    ["//evil.example", "/dashboard"],
    ["", "/dashboard"],
    [undefined, "/dashboard"],
  ])("next=%s goes to %s", async (next, destination) => {
    await expect(visit(next)).rejects.toThrow(new Error(`REDIRECT ${destination}`));
  });
});

it("signed out: login returns to this page with next kept", async () => {
  getSession.mockResolvedValue({ data: { session: null } });
  const returnTo = "/policy-updated?next=%2Fdashboard%2Fbook";
  await expect(visit("/dashboard/book")).rejects.toThrow(
    new Error(`REDIRECT /login?returnTo=${encodeURIComponent(returnTo)}`),
  );
});
