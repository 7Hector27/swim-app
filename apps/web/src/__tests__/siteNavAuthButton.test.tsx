import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const { mockUsePathname } = vi.hoisted(() => ({
  mockUsePathname: vi.fn((): string => "/"),
}));

vi.mock("next/navigation", () => ({
  usePathname: mockUsePathname,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/Providers", () => ({
  useSession: () => ({ isSignedIn: false, userName: null, role: null, isViewer: false }),
}));

vi.mock("@/components/ThemeLogo", () => ({
  default: () => <span data-testid="theme-logo" />,
}));

vi.mock("@/components/ThemeToggle", () => ({
  default: () => <button type="button" data-testid="theme-toggle" />,
}));

vi.mock("@/components/ProfileMenu", () => ({
  default: () => <span data-testid="profile-menu" />,
}));

import SiteNav from "../components/SiteNav/SiteNav";

beforeEach(() => {
  mockUsePathname.mockReset();
  mockUsePathname.mockReturnValue("/");
});

describe("SiteNav auth button swap", () => {
  it("shows 'Log in' pointing to /login on a generic signed-out page", () => {
    mockUsePathname.mockReturnValue("/");
    render(<SiteNav />);
    const link = screen.getByRole("link", { name: "Log in" });
    expect(link).toHaveAttribute("href", "/login");
  });

  it("shows 'Create account' pointing to /signup when on /login", () => {
    mockUsePathname.mockReturnValue("/login");
    render(<SiteNav />);
    const link = screen.getByRole("link", { name: "Create account" });
    expect(link).toHaveAttribute("href", "/signup");
    expect(screen.queryByRole("link", { name: "Log in" })).not.toBeInTheDocument();
  });

  it("shows 'Log in' pointing to /login when on /signup", () => {
    mockUsePathname.mockReturnValue("/signup");
    render(<SiteNav />);
    const link = screen.getByRole("link", { name: "Log in" });
    expect(link).toHaveAttribute("href", "/login");
    expect(screen.queryByRole("link", { name: "Create account" })).not.toBeInTheDocument();
  });

  it("shows 'Log in' pointing to /login when on /forgot-password", () => {
    mockUsePathname.mockReturnValue("/forgot-password");
    render(<SiteNav />);
    const link = screen.getByRole("link", { name: "Log in" });
    expect(link).toHaveAttribute("href", "/login");
  });

  it("uses the filled accent-on-section button on every signed-out page", () => {
    for (const path of ["/", "/login", "/signup", "/forgot-password"]) {
      mockUsePathname.mockReturnValue(path);
      const { unmount } = render(<SiteNav />);
      const link = screen.getByRole("link", {
        name: path === "/login" ? "Create account" : "Log in",
      });
      expect(link.className).toContain("bg-accent-on-section");
      // White on this blue is only 2.74:1 in light theme.
      expect(link.className).toContain("text-medal-ink");
      expect(link.className).not.toContain("border-divider-section");
      unmount();
    }
  });

  it("keeps Pricing and FAQ on all signed-out pages", () => {
    mockUsePathname.mockReturnValue("/login");
    render(<SiteNav />);
    expect(screen.getByRole("link", { name: "Pricing" })).toHaveAttribute("href", "/pricing");
    expect(screen.getByRole("link", { name: "FAQ" })).toHaveAttribute("href", "/faq");
    expect(screen.getByTestId("theme-toggle")).toBeInTheDocument();
  });
});
