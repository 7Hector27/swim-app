import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const signOut = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { signOut } }),
}));

import { GET } from "@/app/api/signout/route";

async function loginUrlFor(query: string): Promise<URL> {
  const response = await GET(new NextRequest(`http://localhost:3000/api/signout${query}`));
  return new URL(response.headers.get("location")!);
}

describe("GET /api/signout", () => {
  beforeEach(() => signOut.mockReset());

  it("signs out this browser only and goes to login", async () => {
    const loginUrl = await loginUrlFor("");
    expect(signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    expect(loginUrl.href).toBe("http://localhost:3000/login");
  });

  it("explains an ended session and keeps the page to go back to", async () => {
    const loginUrl = await loginUrlFor("?reason=expired&returnTo=%2Fdashboard%2Flessons");
    expect(loginUrl.pathname).toBe("/login");
    expect(loginUrl.searchParams.get("notice")).toBe("session-expired");
    expect(loginUrl.searchParams.get("returnTo")).toBe("/dashboard/lessons");
  });

  it.each(["https://evil.test/login", "//evil.test", "javascript:alert(1)"])(
    "drops an off-site return address: %s",
    async (returnTo) => {
      const loginUrl = await loginUrlFor(`?returnTo=${encodeURIComponent(returnTo)}`);
      expect(loginUrl.href).toBe("http://localhost:3000/login");
    },
  );
});
