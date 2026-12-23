// Tabs on the redesigned parent Lessons page: proper role=tablist/tab
// semantics, aria-selected reflects the active tab, URL sync writes
// ?tab=past when Past is selected and strips it on Upcoming, and arrow
// keys flip between the two.

import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

process.env["NEXT_PUBLIC_API_URL"] = "http://localhost:3001";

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

const { mockSearchParams, mockRouterReplace } = vi.hoisted(() => ({
  mockSearchParams: new URLSearchParams(),
  mockRouterReplace: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockRouterReplace, push: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => mockSearchParams,
}));

import ParentLessonsContent from "../content/ParentLessonsContent/ParentLessonsContent";

const NOW_ISO = "2026-10-26T17:00:00.000Z";

beforeEach(() => {
  vi.clearAllMocks();
  // Reset the shared URLSearchParams between tests.
  for (const key of Array.from(mockSearchParams.keys())) mockSearchParams.delete(key);
});

function renderPage() {
  return render(
    <ParentLessonsContent
      initialLessons={[]}
      initialHasMore={false}
      initialPast={[]}
      initialPastCursor={null}
      nowIso={NOW_ISO}
    />,
  );
}

describe("Tabs semantics and URL sync", () => {
  it("renders a tablist with two tabs and Upcoming selected by default", () => {
    renderPage();
    const tablist = screen.getByRole("tablist", { name: /Lesson timeline/i });
    expect(tablist).toBeInTheDocument();
    const upcoming = screen.getByRole("tab", { name: /^Upcoming$/ });
    const past = screen.getByRole("tab", { name: /^Past$/ });
    expect(upcoming).toHaveAttribute("aria-selected", "true");
    expect(past).toHaveAttribute("aria-selected", "false");
  });

  it("clicking Past writes tab=past into the URL via router.replace and clicking Upcoming strips it", () => {
    renderPage();
    const past = screen.getByRole("tab", { name: /^Past$/ });
    fireEvent.click(past);
    expect(mockRouterReplace).toHaveBeenLastCalledWith("/dashboard/lessons?tab=past", {
      scroll: false,
    });

    // Seed the URL with tab=past and rerender so we exercise the strip branch.
    mockSearchParams.set("tab", "past");
    renderPage();
    const upcoming = screen.getAllByRole("tab", { name: /^Upcoming$/ })[0];
    expect(upcoming).toBeDefined();
    fireEvent.click(upcoming!);
    expect(mockRouterReplace).toHaveBeenLastCalledWith("/dashboard/lessons", {
      scroll: false,
    });
  });

  it("arrow keys flip between the two tabs", () => {
    renderPage();
    const upcoming = screen.getByRole("tab", { name: /^Upcoming$/ });
    fireEvent.keyDown(upcoming, { key: "ArrowRight" });
    expect(mockRouterReplace).toHaveBeenLastCalledWith("/dashboard/lessons?tab=past", {
      scroll: false,
    });
  });

  it("renders the Past content when the URL already carries tab=past", () => {
    mockSearchParams.set("tab", "past");
    render(
      <ParentLessonsContent
        initialLessons={[]}
        initialHasMore={false}
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    const past = screen.getByRole("tab", { name: /^Past$/ });
    expect(past).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/No past lessons yet/)).toBeInTheDocument();
  });
});
