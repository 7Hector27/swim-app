import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { mockFetchMe, mockFetchHousehold, mockSummary } = vi.hoisted(() => ({
  mockFetchHousehold: vi.fn(),
  mockFetchMe: vi.fn(),
  mockSummary: vi.fn(),
}));

vi.mock("next/navigation", () => ({ usePathname: () => "/lessons" }));
vi.mock("@/lib/logout", () => ({ logout: vi.fn() }));
vi.mock("@/lib/api/me", () => ({ fetchMe: mockFetchMe }));
vi.mock("@/lib/api/households", () => ({ fetchHousehold: mockFetchHousehold }));
vi.mock("@/lib/api/leaderboard", () => ({ fetchLeaderboardSummary: mockSummary }));
vi.mock("@/components/Providers", () => ({ useSession: () => ({ isSignedIn: false }) }));

import NotFound, { metadata } from "@/app/not-found";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import HowItWorksSection from "@/content/HomepageContent/HowItWorksSection";
import PricingContent from "@/content/PricingContent";

vi.stubGlobal(
  "IntersectionObserver",
  class {
    observe() {}
    disconnect() {}
    unobserve() {}
  },
);

afterEach(cleanup);

describe("404 page", () => {
  it("offers the way home, booking and popular pages", async () => {
    mockFetchMe.mockResolvedValue({ ok: false });
    mockSummary.mockResolvedValue({ qualifying: ["club"] });
    const { container } = render(await NotFound());

    expect(metadata.title).toBe("Page not found · Axiom Aquatics");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Lost in the deep end.");
    expect(container.querySelector("svg text")?.closest("svg")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    const links = screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")]);
    expect(links).toEqual([
      ["Back to home", "/"],
      ["Book a lesson", "/signup"],
      ["Lessons", "/lessons"],
      ["Pricing", "/pricing"],
      ["FAQ", "/faq"],
      ["Leaderboards", "/leaderboard"],
    ]);
  });

  it.each([
    ["parent", "/dashboard/book"],
    ["coach", "/coach/book"],
  ])("sends a signed-in %s to their own booking page", async (role, href) => {
    mockFetchMe.mockResolvedValue({ ok: true, profile: { role } });
    mockFetchHousehold.mockResolvedValue({ ok: true, household: { myRole: "owner" } });
    mockSummary.mockResolvedValue(null);
    render(await NotFound());
    expect(screen.getByRole("link", { name: "Book a lesson" })).toHaveAttribute("href", href);
    expect(screen.queryByRole("link", { name: "Leaderboards" })).toBeNull();
  });
});

describe("404 page for a parent who can't book", () => {
  it.each([
    ["a viewer", { ok: true, household: { myRole: "viewer" } }],
    ["a parent whose household didn't load", { ok: false, status: 500 }],
  ])("offers %s their lessons instead", async (_name, household) => {
    mockFetchMe.mockResolvedValue({ ok: true, profile: { role: "parent" } });
    mockFetchHousehold.mockResolvedValue(household);
    mockSummary.mockResolvedValue(null);
    render(await NotFound());
    expect(screen.queryByRole("link", { name: "Book a lesson" })).toBeNull();
    expect(screen.getByRole("link", { name: "See your lessons" })).toHaveAttribute(
      "href",
      "/dashboard/lessons",
    );
  });
});

describe("links to the lessons page", () => {
  it("lists Lessons, Pricing and FAQ in the header and the phone menu", () => {
    render(<SiteNav />);
    const labels = () =>
      screen
        .getAllByRole("link")
        .map((link) => link.textContent)
        .filter((label) => ["Lessons", "Pricing", "FAQ"].includes(label ?? ""));
    expect(labels()).toEqual(["Lessons", "Pricing", "FAQ"]);

    const trigger = screen.getByRole("button", { name: "Menu" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(labels()).toHaveLength(6);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(labels()).toHaveLength(3);
    expect(trigger).toHaveFocus();
  });

  it("marks the current page in the header and the phone menu", () => {
    render(<SiteNav />);
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const current = screen.getAllByRole("link", { current: "page" });
    expect(current.map((link) => link.textContent)).toEqual(["Lessons", "Lessons"]);
  });

  it("links from the footer, How lessons work and pricing", () => {
    render(<SiteFooter hasAnyBoard />);
    expect(screen.getByRole("link", { name: "Lessons" })).toHaveAttribute("href", "/lessons");
    cleanup();
    for (const page of [<HowItWorksSection key="how" />, <PricingContent key="pricing" isAuthenticatedParent={false} />]) {
      render(page);
      expect(screen.getByRole("link", { name: "Learn more about lessons" })).toHaveAttribute(
        "href",
        "/lessons",
      );
      cleanup();
    }
  });
});
