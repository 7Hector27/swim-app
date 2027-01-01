import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockReload, mockResend, mockPathname, session } = vi.hoisted(() => ({
  mockReload: vi.fn(),
  mockResend: vi.fn(),
  mockPathname: vi.fn(() => "/"),
  session: { current: {} as Record<string, unknown> },
}));

vi.mock("@/lib/reloadPage", () => ({ reloadPage: mockReload }));
vi.mock("@/lib/actions/resendConfirmation", () => ({ resendConfirmation: mockResend }));
vi.mock("@/lib/logout", () => ({ logout: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: mockPathname }));
vi.mock("@/components/Providers", () => ({ useSession: () => session.current }));
vi.mock("@/components/ParentNav", () => ({ default: () => <p>Parent menu</p> }));
vi.mock("@/components/CoachNav", () => ({ default: () => <p>Coach menu</p> }));
vi.mock("@/components/ProfileMenu", () => ({ default: () => <p>My account</p> }));
vi.mock("@/components/ThemeToggle", () => ({ default: () => null }));

import RouteError from "@/app/error";
import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import NavController from "@/components/NavController";
import ResendConfirmationButton from "@/components/ResendConfirmationButton";
import SessionErrorText from "@/components/SessionErrorText";
import { loginStateForError } from "@/content/LoginContent/helpers";
import { policyReturnPath } from "@/lib/policyReturnPath";
import { SESSION_EXPIRED_MESSAGE } from "@/lib/sessionExpired";
import { sessionStateFromMe } from "@/lib/sessionState";

const SITE_URL = "https://example.test";

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("loginStateForError", () => {
  it("offers a new email only when the password was right", () => {
    expect(loginStateForError({ code: "email_not_confirmed", status: 400 }, "a@b.test")).toEqual({
      error: null,
      unconfirmedEmail: "a@b.test",
    });
    expect(loginStateForError({ code: "invalid_credentials", status: 400 }, "a@b.test")).toEqual({
      error: "Email or password is incorrect.",
    });
  });

  it.each([
    [{ status: 429 }, /Too many tries/],
    [{ status: 500 }, /couldn't sign you in right now/],
    [{ status: 0 }, /couldn't sign you in right now/],
    [{}, /couldn't sign you in right now/],
  ])("doesn't blame the password for %j", (error, message) => {
    expect(loginStateForError(error, "a@b.test").error).toMatch(message);
  });
});

describe("ResendConfirmationButton", () => {
  it("sends once, then makes the person wait a minute", async () => {
    // The shared setup already fakes Date, which has to be undone first.
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    mockResend.mockResolvedValue("sent");
    render(<ResendConfirmationButton email="a@b.test" returnTo="/invite/abc" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send it again" })));
    expect(mockResend).toHaveBeenCalledWith("a@b.test", "/invite/abc");
    expect(screen.getByRole("status")).toHaveTextContent("A new link is on its way");

    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Send again in/ })));
    expect(mockResend).toHaveBeenCalledTimes(1);

    for (let second = 0; second < 60; second++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send it again" })));
    expect(mockResend).toHaveBeenCalledTimes(2);
  });

  it("says so when the limit is reached", async () => {
    mockResend.mockResolvedValue("limited");
    render(<ResendConfirmationButton email="a@b.test" />);
    await act(async () => fireEvent.click(screen.getByRole("button")));
    expect(screen.getByRole("status")).toHaveTextContent("Wait a while");
  });
});

describe("inactive account", () => {
  it("can log out and reach Coach", () => {
    render(<AccountInactiveScreen />);
    expect(screen.getByRole("button", { name: "Log out" })).toHaveAttribute("type", "submit");
    expect(screen.getByRole("link", { name: /call Coach Jason/ })).toBeInTheDocument();
  });
});

describe("header when the account or our server has a problem", () => {
  function renderNav(sessionState: string, pathname: string) {
    session.current = { isSignedIn: false, role: null, sessionState };
    mockPathname.mockReturnValue(pathname);
    render(<NavController hasAnyBoard={false} />);
  }

  it("offers Log out, not Log in, to an inactive account", () => {
    renderNav("inactive", "/dashboard");
    expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Log in" })).toBeNull();
  });

  it.each([
    ["/dashboard/lessons", "Parent menu"],
    ["/household", "Parent menu"],
    ["/coach/schedule", "Coach menu"],
    ["/account", "My account"],
  ])("keeps the signed-in menu on %s while our server is down", (pathname, menu) => {
    renderNav("unavailable", pathname);
    expect(screen.getByText(menu)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Log in" })).toBeNull();
  });

  it("tells signed out, inactive and server trouble apart", () => {
    expect(sessionStateFromMe({ ok: false, status: 401 })).toBe("none");
    expect(sessionStateFromMe({ ok: false, status: 403 })).toBe("inactive");
    expect(sessionStateFromMe({ ok: false, status: 503 })).toBe("unavailable");
  });
});

describe("error page", () => {
  it("reloads on Try again, and has a main area and its own title", () => {
    render(<RouteError />);
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(document.title).toBe("Something went wrong · Axiom Aquatics");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(mockReload).toHaveBeenCalledTimes(1);
  });
});

describe("SessionErrorText", () => {
  it("links to sign in and back when the session ended", () => {
    render(<SessionErrorText message={SESSION_EXPIRED_MESSAGE} returnPath="/dashboard/book?resume=1" />);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/login?returnTo=%2Fdashboard%2Fbook%3Fresume%3D1",
    );
  });

  it("leaves other messages alone", () => {
    render(<SessionErrorText message="That time was just taken." />);
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("policyReturnPath", () => {
  it.each([
    ["/dashboard/book?resume=1", "/dashboard/book?resume=1"],
    ["/policy-updated", "/dashboard"],
    ["/policy-updated?next=/policy-updated", "/dashboard"],
    ["/policy-updated/", "/dashboard"],
    ["https://evil.test/x", "/dashboard"],
    ["//evil.test", "/dashboard"],
    [undefined, "/dashboard"],
  ])("%s goes to %s", (next, expected) => {
    expect(policyReturnPath(next, SITE_URL)).toBe(expected);
  });
});
