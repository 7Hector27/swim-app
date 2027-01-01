import { describe, expect, it, vi } from "vitest";

const { fetchBalanceMock, fetchHistoryMock } = vi.hoisted(() => ({
  fetchBalanceMock: vi.fn(),
  fetchHistoryMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/lib/requireAuth", () => ({
  requireAuth: () => Promise.resolve({ profile: { role: "coach" }, accessToken: "token" }),
}));
vi.mock("@/lib/api/balance", () => ({
  fetchBalance: fetchBalanceMock,
  fetchBalanceHistory: fetchHistoryMock,
}));

import BalancePage from "@/app/account/balance/page";
import BalanceHistoryPage from "@/app/account/balance/history/page";

describe("parent balance pages opened by a coach", () => {
  it("sends the coach to their dashboard without loading a balance", async () => {
    await expect(BalancePage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      "redirect:/dashboard",
    );
    await expect(BalanceHistoryPage()).rejects.toThrow("redirect:/dashboard");
    expect(fetchBalanceMock).not.toHaveBeenCalled();
    expect(fetchHistoryMock).not.toHaveBeenCalled();
  });
});
