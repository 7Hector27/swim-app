import type { ComponentProps, MouseEvent } from "react";
import { vi, describe, it, expect, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";

const { mockUnread, mockList, mockReadAll, mockMarkRead } = vi.hoisted(() => ({
  mockUnread: vi.fn(),
  mockList: vi.fn(),
  mockReadAll: vi.fn(),
  mockMarkRead: vi.fn(),
}));

vi.mock("@/lib/api/coachAlerts", () => ({
  fetchUnreadCount: mockUnread,
  fetchNotifications: mockList,
  markAllNotificationsRead: mockReadAll,
  markNotificationRead: mockMarkRead,
  COACH_NOTIFICATIONS_CHANGED_EVENT: "coach-notifications:changed",
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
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

import CoachNotificationBell from "../components/CoachNotificationBell/CoachNotificationBell";

beforeEach(() => {
  vi.clearAllMocks();
  mockUnread.mockResolvedValue({ ok: true, data: { count: 0 } });
  mockList.mockResolvedValue({ ok: true, data: { items: [], unreadCount: 0 } });
  mockReadAll.mockResolvedValue({ ok: true, status: 204 });
  mockMarkRead.mockResolvedValue({ ok: true, status: 204 });
});

function panelContent() {
  return within(screen.getByRole("dialog", { name: "Notifications" }));
}

describe("CoachNotificationBell", () => {
  it("renders without a badge when the unread count is zero", async () => {
    render(<CoachNotificationBell />);
    await waitFor(() => expect(mockUnread).toHaveBeenCalled());
    const trigger = screen.getByRole("button", { name: /notifications/i });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    // Badge is aria-hidden so the accessible label carries the count. With
    // 0 unread, the label omits the count entirely.
    expect(trigger).toHaveAccessibleName("Notifications");
  });

  it("shows the badge count when there are unread notifications", async () => {
    mockUnread.mockResolvedValue({ ok: true, data: { count: 3 } });
    render(<CoachNotificationBell />);
    await waitFor(() => expect(screen.getByText("3")).toBeInTheDocument());
    expect(
      screen.getByRole("button", { name: /3 unread/i }),
    ).toBeInTheDocument();
  });

  it("shows the same number on the badge and in the 'N new' label", async () => {
    mockUnread.mockResolvedValue({ ok: true, data: { count: 42 } });
    mockList.mockResolvedValue({ ok: true, data: { items: [], unreadCount: 42 } });
    render(<CoachNotificationBell />);
    await waitFor(() => expect(screen.getByText("42")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /42 unread/i }));
    expect(panelContent().getByText("42 new")).toBeInTheDocument();
  });

  it("replaces the short line with 'Needs your OK' and the swimmer for requests", async () => {
    mockList.mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            id: "n1",
            category: "booking_request",
            urgency: "standard",
            icon: "request",
            title: "6 lessons requested",
            body: "Aldito Q. · first Thu, Jan 7 at 4:00 PM",
            subject: "Aldito Q.",
            context: "Aldo House Pool",
            needsApproval: true,
            clickUrl: "/coach/batches/b1",
            createdAt: new Date().toISOString(),
            readAt: null,
            lessonId: null,
            batchId: "b1",
            scrubbed: false,
          },
        ],
        unreadCount: 1,
      },
    });
    render(<CoachNotificationBell />);
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));
    const row = await panelContent().findByRole("link", { name: /6 lessons requested/ });
    expect(row).toHaveTextContent("Needs your OK · Aldito Q.");
    expect(row).not.toHaveTextContent("Aldo House Pool");
    expect(panelContent().queryByRole("link", { name: /review/i })).not.toBeInTheDocument();
  });

  it("moves focus into the panel and back to the bell on Escape", async () => {
    render(<CoachNotificationBell />);
    const trigger = screen.getByRole("button", { name: "Notifications" });
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "Notifications" })).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole("dialog", { name: "Notifications" })).not.toBeInTheDocument();
  });

  it("keeps the scrim up until the tap finishes, so nothing underneath is pressed", () => {
    render(<CoachNotificationBell />);
    const trigger = screen.getByRole("button", { name: "Notifications" });
    fireEvent.click(trigger);
    const scrim = screen.getByTestId("notification-scrim");
    fireEvent.pointerDown(scrim);
    expect(scrim).toHaveAttribute("data-state", "open");
    fireEvent.click(scrim);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("closes on an outside press but not on one inside the panel", async () => {
    render(<CoachNotificationBell />);
    const trigger = screen.getByRole("button", { name: "Notifications" });
    fireEvent.click(trigger);
    fireEvent.pointerDown(screen.getByRole("dialog", { name: "Notifications" }));
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.pointerDown(document.body);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("opens the panel and lists notifications", async () => {
    mockUnread.mockResolvedValue({ ok: true, data: { count: 1 } });
    mockList.mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            id: "n1",
            category: "booking_request",
            urgency: "urgent",
            title: "New booking request",
            body: "Alex R., Tue 4:30 PM at Egret Park",
            clickUrl: "/coach/lessons/l1",
            createdAt: new Date().toISOString(),
            readAt: null,
            lessonId: "l1",
            batchId: null,
            icon: "request",
            subject: "Alex R.",
            context: null,
            needsApproval: false,
            scrubbed: false,
          },
        ],
        unreadCount: 1,
      },
    });
    render(<CoachNotificationBell />);
    await waitFor(() => expect(screen.getByText("1")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /1 unread/i }));
    await waitFor(() =>
      expect(panelContent().getByText("New booking request")).toBeInTheDocument(),
    );
  });

  it("links a notification to its URL and marks it read on click", async () => {
    mockUnread.mockResolvedValue({ ok: true, data: { count: 1 } });
    mockList.mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            id: "n1",
            category: "booking_request",
            urgency: "standard",
            title: "New booking request",
            body: "A swimmer, Tue 4:30 PM at Egret Park",
            clickUrl: "/coach/lessons/l1",
            createdAt: new Date().toISOString(),
            readAt: null,
            lessonId: "l1",
            batchId: null,
            icon: "request",
            subject: "Alex R.",
            context: null,
            needsApproval: false,
            scrubbed: false,
          },
        ],
        unreadCount: 1,
      },
    });
    render(<CoachNotificationBell />);
    await waitFor(() => expect(screen.getByText("1")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));
    await waitFor(() =>
      expect(panelContent().getByText("New booking request")).toBeInTheDocument(),
    );

    const row = panelContent().getByRole("link", { name: /new booking request/i });
    expect(row).toHaveAttribute("href", "/coach/lessons/l1");
    fireEvent.click(row);
    expect(mockMarkRead).toHaveBeenCalledWith("n1");
  });

  it("mark-all-as-read clears the badge count", async () => {
    mockUnread.mockResolvedValue({ ok: true, data: { count: 2 } });
    mockList.mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            id: "n1",
            category: "booking_request",
            urgency: "standard",
            title: "T1",
            body: "B1",
            clickUrl: "/coach/lessons/l1",
            createdAt: new Date().toISOString(),
            readAt: null,
            lessonId: "l1",
            batchId: null,
            icon: "request",
            subject: "Alex R.",
            context: null,
            needsApproval: false,
            scrubbed: false,
          },
        ],
        unreadCount: 2,
      },
    });
    render(<CoachNotificationBell />);
    await waitFor(() => expect(screen.getByText("2")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));
    await waitFor(() => expect(panelContent().getByText("T1")).toBeInTheDocument());
    fireEvent.click(panelContent().getByRole("button", { name: /mark all read/i }));
    await waitFor(() => {
      expect(mockReadAll).toHaveBeenCalled();
      // Badge gone.
      expect(screen.queryByText("2")).not.toBeInTheDocument();
    });
  });

  it("refreshes the badge immediately when another screen fires the changed event", async () => {
    // Start with 3 unread; a different screen marks all read and dispatches
    // COACH_NOTIFICATIONS_CHANGED_EVENT. The bell must requery and show 0
    // without waiting for the 60-second poll.
    mockUnread.mockResolvedValueOnce({ ok: true, data: { count: 3 } });
    render(<CoachNotificationBell />);
    await waitFor(() => expect(screen.getByText("3")).toBeInTheDocument());

    mockUnread.mockResolvedValueOnce({ ok: true, data: { count: 0 } });
    await act(async () => {
      window.dispatchEvent(new Event("coach-notifications:changed"));
    });
    await waitFor(() => expect(screen.queryByText("3")).not.toBeInTheDocument());
    expect(
      screen.getByRole("button", { name: "Notifications" }),
    ).toBeInTheDocument();
  });

  it("renders scrubbed rows without a link", async () => {
    mockUnread.mockResolvedValue({ ok: true, data: { count: 0 } });
    mockList.mockResolvedValue({
      ok: true,
      data: {
        items: [
          {
            id: "n1",
            category: "booking_request",
            urgency: "standard",
            title: "Booking request",
            body: "No longer available · 2026-09-01",
            clickUrl: "",
            createdAt: "2026-09-01T10:00:00Z",
            readAt: null,
            lessonId: null,
            batchId: null,
            icon: "request",
            subject: "Alex R.",
            context: null,
            needsApproval: false,
            scrubbed: true,
          },
        ],
        unreadCount: 0,
      },
    });
    render(<CoachNotificationBell />);
    await waitFor(() => expect(mockUnread).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));
    await waitFor(() =>
      expect(panelContent().getByText(/No longer available/)).toBeInTheDocument(),
    );
    expect(panelContent().queryByRole("link", { name: /booking request/i })).not.toBeInTheDocument();
  });
});
