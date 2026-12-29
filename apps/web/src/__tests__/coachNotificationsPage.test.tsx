import type { ComponentProps, MouseEvent } from "react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";

import type { CoachNotificationListItem } from "@swim-app/shared";

const { mockList, mockReadAll, mockMarkRead } = vi.hoisted(() => ({
  mockList: vi.fn(),
  mockReadAll: vi.fn(),
  mockMarkRead: vi.fn(),
}));

vi.mock("@/lib/api/coachAlerts", () => ({
  fetchNotifications: mockList,
  markAllNotificationsRead: mockReadAll,
  markNotificationRead: mockMarkRead,
  COACH_NOTIFICATIONS_CHANGED_EVENT: "coach-notifications:changed",
}));

// Keeps jsdom from attempting a real navigation; href is what matters here.
vi.mock("next/link", async () => {
  const { createElement } = await import("react");
  return {
    default: ({ onClick, ...props }: ComponentProps<"a">) =>
      createElement("a", {
        ...props,
        onClick: (event: MouseEvent<HTMLAnchorElement>) => {
          event.preventDefault();
          onClick?.(event);
        },
      }),
  };
});

import CoachNotificationsContent from "../content/CoachNotificationsContent/CoachNotificationsContent";

function makeItem(partial: Partial<CoachNotificationListItem> & Pick<CoachNotificationListItem, "id" | "createdAt">): CoachNotificationListItem {
  return {
    id: partial.id,
    category: partial.category ?? "booking_request",
    urgency: partial.urgency ?? "standard",
    icon: partial.icon ?? "booked",
    subject: partial.subject ?? "Lily C.",
    context: partial.context ?? null,
    needsApproval: partial.needsApproval ?? false,
    title: partial.title ?? `Title ${partial.id}`,
    body: partial.body ?? `Body ${partial.id}`,
    clickUrl: partial.clickUrl ?? `/coach/lessons/${partial.id}`,
    createdAt: partial.createdAt,
    readAt: partial.readAt ?? null,
    lessonId: partial.lessonId ?? null,
    batchId: partial.batchId ?? null,
    scrubbed: partial.scrubbed ?? false,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockReadAll.mockResolvedValue({ ok: true, status: 204 });
  mockMarkRead.mockResolvedValue({ ok: true, status: 204 });
});

describe("CoachNotificationsContent - grouping", () => {
  it("groups items into Today / Yesterday / Earlier by LA date", async () => {
    vi.setSystemTime(new Date("2026-10-29T17:00:00.000Z"));
    const items = [
      makeItem({ id: "today-1", createdAt: "2026-10-29T18:00:00.000Z" }), // Thu 11am LA = Today
      makeItem({ id: "yest-1", createdAt: "2026-10-29T05:00:00.000Z" }), // Wed 10pm LA, already Thu in UTC
      makeItem({ id: "week-1", createdAt: "2026-10-27T18:00:00.000Z" }), // Tue 11am LA = Earlier
      makeItem({ id: "old-1", createdAt: "2026-10-20T18:00:00.000Z" }), // prev week = Earlier
    ];
    mockList.mockResolvedValue({
      ok: true,
      data: { items, unreadCount: 4, needsApprovalCount: 0, hasMore: false },
    });
    render(<CoachNotificationsContent />);
    await waitFor(() => expect(mockList).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText(/Today/)).toBeInTheDocument());

    // Each group heading has an aria-labelledby matching its section;
    // scope assertions to the section with that heading so we don't
    // accidentally match page-level copy.
    const todaySection = screen.getByRole("region", { name: "Today" });
    expect(within(todaySection).getByText("Title today-1")).toBeInTheDocument();

    const yesterdaySection = screen.getByRole("region", { name: "Yesterday" });
    expect(within(yesterdaySection).getByText("Title yest-1")).toBeInTheDocument();

    const earlierSection = screen.getByRole("region", { name: "Earlier" });
    expect(within(earlierSection).getByText("Title week-1")).toBeInTheDocument();
    expect(within(earlierSection).getByText("Title old-1")).toBeInTheDocument();
  });

  it("omits groups that would be empty", async () => {
    vi.setSystemTime(new Date("2026-10-29T17:00:00.000Z"));
    const items = [
      makeItem({ id: "today-1", createdAt: "2026-10-29T18:00:00.000Z" }),
    ];
    mockList.mockResolvedValue({
      ok: true,
      data: { items, unreadCount: 1, needsApprovalCount: 0, hasMore: false },
    });
    render(<CoachNotificationsContent />);
    await waitFor(() => expect(screen.getByText(/Today/)).toBeInTheDocument());
    expect(screen.queryByText("Yesterday")).not.toBeInTheDocument();
    expect(screen.queryByText("Earlier")).not.toBeInTheDocument();
  });
});

describe("CoachNotificationsContent - Load more", () => {
  it("renders Load more when hasMore=true and appends the next page on click", async () => {
    const firstPage = Array.from({ length: 20 }, (_, index) =>
      makeItem({
        id: `n-${index}`,
        createdAt: new Date(Date.now() - index * 60_000).toISOString(),
      }),
    );
    mockList.mockResolvedValueOnce({
      ok: true,
      data: { items: firstPage, unreadCount: 20, needsApprovalCount: 0, hasMore: true },
    });

    render(<CoachNotificationsContent />);
    await waitFor(() => expect(screen.getByText("Title n-0")).toBeInTheDocument());

    const loadMore = screen.getByRole("button", { name: /load more/i });
    expect(loadMore).toBeInTheDocument();

    const secondPage = [
      makeItem({
        id: "n-20",
        createdAt: new Date(Date.now() - 21 * 60_000).toISOString(),
      }),
    ];
    mockList.mockResolvedValueOnce({
      ok: true,
      data: { items: [...firstPage, ...secondPage], unreadCount: 20, needsApprovalCount: 0, hasMore: false },
    });

    fireEvent.click(loadMore);

    await waitFor(() => expect(screen.getByText("Title n-20")).toBeInTheDocument());
    // Asks for the first 40 again rather than rows 21 to 40.
    expect(mockList).toHaveBeenCalledWith({
      order: "chronological",
      filter: "all",
      offset: 0,
      limit: 40,
    });
    expect(screen.queryByRole("button", { name: /load more/i })).not.toBeInTheDocument();
  });

  it("keeps Load more when the tab regains focus before it finishes", async () => {
    const makePage = (count: number, hasMore: boolean) => ({
      ok: true,
      data: {
        items: Array.from({ length: count }, (_, index) =>
          makeItem({ id: `n-${index}`, createdAt: new Date(Date.now() - index * 60_000).toISOString() }),
        ),
        unreadCount: count,
        needsApprovalCount: 0,
        hasMore,
      },
    });
    mockList.mockResolvedValueOnce(makePage(20, true));
    render(<CoachNotificationsContent />);
    await screen.findByText("Title n-0");

    mockList.mockReturnValueOnce(new Promise(() => {}));
    fireEvent.click(screen.getByRole("button", { name: /load more/i }));
    mockList.mockResolvedValueOnce(makePage(25, false));
    fireEvent.focus(window);
    expect(await screen.findByText("Title n-24")).toBeInTheDocument();
  });

  it("splits a refresh of more than 100 rows into requests the API accepts", async () => {
    const rows = Array.from({ length: 120 }, (_, index) =>
      makeItem({ id: `n-${index}`, createdAt: new Date(Date.now() - index * 60_000).toISOString() }),
    );
    mockList.mockImplementation(async ({ offset, limit }: { offset: number; limit: number }) => ({
      ok: true,
      data: {
        items: rows.slice(offset, offset + limit),
        unreadCount: 120,
        needsApprovalCount: 0,
        hasMore: offset + limit < rows.length,
      },
    }));
    render(<CoachNotificationsContent />);
    for (const lastVisible of [19, 39, 59, 79, 99]) {
      await screen.findByText(`Title n-${lastVisible}`);
      fireEvent.click(screen.getByRole("button", { name: /load more/i }));
    }
    expect(await screen.findByText("Title n-119")).toBeInTheDocument();
    expect(mockList).toHaveBeenLastCalledWith({
      order: "chronological",
      filter: "all",
      offset: 100,
      limit: 20,
    });
    expect(screen.queryByRole("button", { name: /load more/i })).not.toBeInTheDocument();
  });

  it("does not render Load more when hasMore=false", async () => {
    mockList.mockResolvedValue({
      ok: true,
      data: {
        items: [makeItem({ id: "only", createdAt: new Date().toISOString() })],
        unreadCount: 0,
        needsApprovalCount: 0,
        hasMore: false,
      },
    });
    render(<CoachNotificationsContent />);
    await waitFor(() => expect(screen.getByText("Title only")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /load more/i })).not.toBeInTheDocument();
  });
});

describe("CoachNotificationsContent - destinations", () => {
  // Each row's clickUrl comes from the API; the page's job is to link to it
  // and mark the row read.
  const CASES: Array<[string, string]> = [
    // New request / cancellation / reschedule / expiring / auto-approved
    // for a single lesson all route to that lesson's coach page.
    ["booking_request lesson", "/coach/lessons/l1"],
    ["request_expiring_soon", "/coach/lessons/l2"],
    ["parent_change lesson canceled", "/coach/lessons/l3"],
    ["parent_change lesson rescheduled", "/coach/lessons/l4"],
    ["auto_approved_summary", "/coach/lessons/l5"],
    // Batch request and batch cancel → batch page.
    ["booking_request batch", "/coach/batches/b1"],
    ["parent_change batch", "/coach/batches/b2"],
    // Calendar disconnected → account.
    ["calendar_disconnected", "/account"],
    // Daily summary → coach schedule (defaults to today).
    ["daily_summary", "/coach/schedule"],
  ];

  for (const [label, url] of CASES) {
    it(`links a ${label} notification to ${url} and marks it read`, async () => {
      mockList.mockResolvedValue({
        ok: true,
        data: {
          items: [
            makeItem({
              id: `${label}-id`,
              createdAt: new Date().toISOString(),
              clickUrl: url,
              title: `Click me ${label}`,
            }),
          ],
          unreadCount: 1,
          needsApprovalCount: 0,
        hasMore: false,
        },
      });
      render(<CoachNotificationsContent />);
      await waitFor(() =>
        expect(screen.getByText(`Click me ${label}`)).toBeInTheDocument(),
      );
      const link = screen.getByRole("link", { name: `Click me ${label}` });
      expect(link).toHaveAttribute("href", url);
      fireEvent.click(link);
      expect(mockMarkRead).toHaveBeenCalledWith(`${label}-id`);
      expect(within(screen.getByRole("listitem")).queryByText("Unread")).not.toBeInTheDocument();
    });
  }

  it("fallback: a scrubbed row (target gone) has no link", async () => {
    mockList.mockResolvedValue({
      ok: true,
      data: {
        items: [
          makeItem({
            id: "scrubbed-1",
            createdAt: new Date().toISOString(),
            clickUrl: "",
            scrubbed: true,
            title: "Scrubbed row",
            body: "No longer available",
          }),
        ],
        unreadCount: 0,
        needsApprovalCount: 0,
        hasMore: false,
      },
    });
    render(<CoachNotificationsContent />);
    await waitFor(() => expect(screen.getByText("Scrubbed row")).toBeInTheDocument());
    expect(screen.queryByRole("link", { name: "Scrubbed row" })).not.toBeInTheDocument();
  });
});

describe("CoachNotificationsContent - header, filters and mark as read", () => {
  const PENDING_ITEM = makeItem({
    id: "pending-1",
    createdAt: "2026-10-26T16:00:00.000Z",
    title: "6 lessons requested",
    icon: "request",
    needsApproval: true,
    clickUrl: "/coach/batches/b1",
  });

  function respondWith(items: CoachNotificationListItem[], unreadCount: number, needsApprovalCount: number) {
    mockList.mockResolvedValue({
      ok: true,
      data: { items, unreadCount, needsApprovalCount, hasMore: false },
    });
  }

  it("shows both counts, the tag and a Review link for a pending request", async () => {
    respondWith([PENDING_ITEM], 3, 1);
    render(<CoachNotificationsContent />);
    expect(await screen.findByText("3 unread")).toBeInTheDocument();
    expect(screen.getByText("1 needs your OK")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unread · 3" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Needs your OK · 1" })).toBeInTheDocument();
    const row = screen.getByRole("listitem");
    expect(within(row).getByText("Needs your OK")).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: /^Review/ })).toHaveAttribute("href", "/coach/batches/b1");
  });

  it("hides the needs-your-OK count at zero", async () => {
    respondWith([makeItem({ id: "n1", createdAt: "2026-10-26T16:00:00.000Z" })], 1, 0);
    render(<CoachNotificationsContent />);
    expect(await screen.findByText("1 unread")).toBeInTheDocument();
    expect(screen.queryByText(/needs? your OK/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Review/ })).not.toBeInTheDocument();
  });

  it.each([
    [/^Unread/, "unread"],
    [/^Needs your OK/, "needs_approval"],
    ["Bookings", "bookings"],
    ["Cancellations", "cancellations"],
  ] as const)("the %s chip asks the API for that filter", async (name, filter) => {
    respondWith([PENDING_ITEM], 1, 1);
    render(<CoachNotificationsContent />);
    await screen.findByText("6 lessons requested");
    fireEvent.click(screen.getByRole("button", { name }));
    expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() =>
      expect(mockList).toHaveBeenLastCalledWith({ order: "chronological", filter, offset: 0, limit: 20 }),
    );
  });

  it("ignores a slow response for a filter that is no longer selected", async () => {
    respondWith([], 0, 0);
    render(<CoachNotificationsContent />);
    await screen.findByText("No notifications yet.");

    let finishBookings: (value: unknown) => void = () => {};
    mockList.mockReturnValueOnce(new Promise((resolve) => (finishBookings = resolve)));
    fireEvent.click(screen.getByRole("button", { name: "Bookings" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancellations" }));
    await screen.findByText("No cancellations.");
    await act(async () =>
      finishBookings({
        ok: true,
        data: { items: [PENDING_ITEM], unreadCount: 1, needsApprovalCount: 1, hasMore: false },
      }),
    );
    expect(screen.queryByText("6 lessons requested")).not.toBeInTheDocument();
  });

  it("marks everything read, and restores the rows when the request fails", async () => {
    respondWith([PENDING_ITEM], 1, 1);
    mockReadAll.mockResolvedValue({ ok: false, status: 500 });
    render(<CoachNotificationsContent />);
    await screen.findByText("1 unread");
    fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(screen.getByText("0 unread")).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not mark all as read");
    expect(screen.getByText("1 unread")).toBeInTheDocument();
  });
});
