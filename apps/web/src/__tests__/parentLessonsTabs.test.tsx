// Tabs on the redesigned parent Lessons page: proper role=tablist/tab
// semantics, aria-selected reflects the active tab, URL sync writes
// ?tab=past when Past is selected and strips it on Upcoming, and arrow
// keys flip between the two.

import { vi, describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import type { UpcomingLesson } from "@swim-app/shared";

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
      lessons={[]}
      canManage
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
        lessons={[]}
        canManage
        initialPast={[]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    const past = screen.getByRole("tab", { name: /^Past$/ });
    expect(past).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/No past lessons yet/)).toBeInTheDocument();
  });

  it("labels the panel with the chosen tab", () => {
    renderPage();
    const tab = screen.getByRole("tab", { name: "Upcoming" });
    const panel = screen.getByRole("tabpanel", { name: "Upcoming" });
    expect(tab).toHaveAttribute("aria-controls", panel.id);
  });
});

describe("Past tab", () => {
  const lesson = (id: string, startsAt: string, status: UpcomingLesson["status"]) =>
    ({
      id,
      locationId: "loc-A",
      locationName: "Egret Park",
      startsAt,
      durationMinutes: 30,
      type: "private",
      status,
      swimmers: [{ swimmerId: "sw-1", firstName: "Maya", lastName: "R" }],
      expiresAt: null,
      approvedAt: null,
      declinedAt: null,
      declineReason: null,
      movedAt: null,
      previousStartsAt: null,
      createdAt: "2026-10-01T00:00:00.000Z",
      batchId: null,
      batchMode: null,
    }) satisfies UpcomingLesson;

  it("groups by month and labels each lesson with what happened to it", () => {
    mockSearchParams.set("tab", "past");
    render(
      <ParentLessonsContent
        lessons={[]}
        canManage
        initialPast={[
          lesson("p-1", "2026-11-10T18:00:00.000Z", "canceled"),
          lesson("p-2", "2026-10-20T18:00:00.000Z", "declined"),
          lesson("p-3", "2026-10-13T18:00:00.000Z", "completed"),
        ]}
        initialPastCursor={null}
        nowIso={NOW_ISO}
      />,
    );
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(expect.arrayContaining(["November 2026", "October 2026"]));
    expect(screen.getByText("Canceled")).toBeInTheDocument();
    expect(screen.getByText("Declined")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /October 13, .*Maya, completed/ }),
    ).toBeInTheDocument();
  });
});
