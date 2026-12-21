import { vi, describe, it, expect, beforeEach } from "vitest";
import { useState, type ReactElement } from "react";
import { fireEvent, render, screen } from "@testing-library/react";

const { mockReplace, searchParamsRef } = vi.hoisted(() => ({
  mockReplace: vi.fn(),
  searchParamsRef: { current: new URLSearchParams() },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/test-page",
  useSearchParams: () => searchParamsRef.current,
}));

import Tabs, { type TabDef } from "../Tabs";

type TabKey = "one" | "two" | "three";

const TABS: readonly TabDef<TabKey>[] = [
  { key: "one", label: "One" },
  { key: "two", label: "Two" },
  { key: "three", label: "Three" },
] as const;

function readTab(raw: string | null): TabKey {
  if (raw === "two" || raw === "three") return raw;
  return "one";
}

// Wrapper that mirrors how a real content component uses Tabs: parse the
// active tab from searchParams. This lets the tests click a tab, let the
// mocked router.replace fire, then update searchParamsRef and rerender to
// simulate the URL change the parent would observe.
function Harness({
  initialParam,
  renderPanel,
}: {
  initialParam: string | null;
  renderPanel?: (key: TabKey) => ReactElement;
}) {
  const [rawTab, setRawTab] = useState<string | null>(initialParam);
  const activeTab = readTab(rawTab);
  // Keep the mock searchParams in sync with harness state so Tabs builds
  // URLs that preserve other params.
  if (searchParamsRef.current.get("tab") !== rawTab) {
    const next = new URLSearchParams(searchParamsRef.current.toString());
    if (rawTab === null) next.delete("tab");
    else next.set("tab", rawTab);
    searchParamsRef.current = next;
  }
  mockReplace.mockImplementation((target: string) => {
    const query = target.split("?")[1] ?? "";
    const params = new URLSearchParams(query);
    searchParamsRef.current = params;
    setRawTab(params.get("tab"));
  });
  return (
    <Tabs tabs={TABS} active={activeTab} defaultKey="one" ariaLabel="Test sections">
      {renderPanel ??
        ((key) => (
          <div data-testid={`body-${key}`}>Body for {key}</div>
        ))}
    </Tabs>
  );
}

function setSearchParams(init: string) {
  searchParamsRef.current = new URLSearchParams(init);
}

beforeEach(() => {
  mockReplace.mockClear();
  mockReplace.mockReset();
  setSearchParams("");
});

describe("Tabs — shell", () => {
  it("renders every tab with role=tab and the active one aria-selected", () => {
    render(<Harness initialParam={null} />);
    expect(screen.getByRole("tab", { name: "One" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "Two" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    expect(screen.getByRole("tab", { name: "Three" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  it("wires tab id, aria-controls, roving tabindex, and matching panel attrs", () => {
    render(<Harness initialParam={null} />);
    const one = screen.getByRole("tab", { name: "One" });
    const two = screen.getByRole("tab", { name: "Two" });
    expect(one).toHaveAttribute("id", "tab-one");
    expect(one).toHaveAttribute("aria-controls", "panel-one");
    expect(one).toHaveAttribute("tabindex", "0");
    expect(two).toHaveAttribute("id", "tab-two");
    expect(two).toHaveAttribute("aria-controls", "panel-two");
    expect(two).toHaveAttribute("tabindex", "-1");

    const panelOne = document.getElementById("panel-one")!;
    expect(panelOne.getAttribute("role")).toBe("tabpanel");
    expect(panelOne.getAttribute("aria-labelledby")).toBe("tab-one");
  });

  it("lazy-mounts: inactive panels are not in the DOM until first activated", () => {
    render(<Harness initialParam={null} />);
    expect(screen.getByTestId("body-one")).toBeInTheDocument();
    expect(screen.queryByTestId("body-two")).not.toBeInTheDocument();
    expect(screen.queryByTestId("body-three")).not.toBeInTheDocument();
  });

  it("once activated, a panel stays mounted (hidden) when switching away", () => {
    render(<Harness initialParam={null} />);
    fireEvent.click(screen.getByRole("tab", { name: "Two" }));
    expect(screen.getByTestId("body-two")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "One" }));
    expect(screen.getByTestId("body-one")).toBeInTheDocument();
    // Still in the DOM, just hidden.
    expect(screen.getByTestId("body-two")).toBeInTheDocument();
    expect(document.getElementById("panel-two")?.hasAttribute("hidden")).toBe(true);
  });

  it("clicking a non-default tab replaces the URL with ?tab=<key>, scroll:false", () => {
    render(<Harness initialParam={null} />);
    fireEvent.click(screen.getByRole("tab", { name: "Two" }));
    expect(mockReplace).toHaveBeenCalledWith("/test-page?tab=two", {
      scroll: false,
    });
  });

  it("clicking the default tab drops the ?tab param (clean URL)", () => {
    render(<Harness initialParam="two" />);
    fireEvent.click(screen.getByRole("tab", { name: "One" }));
    expect(mockReplace).toHaveBeenCalledWith("/test-page", { scroll: false });
  });

  it("preserves other query params when switching tabs", () => {
    setSearchParams("league=club&tab=two");
    render(<Harness initialParam="two" />);
    fireEvent.click(screen.getByRole("tab", { name: "Three" }));
    const calledWith = mockReplace.mock.calls[0]?.[0] as string;
    expect(calledWith.startsWith("/test-page?")).toBe(true);
    const query = new URLSearchParams(calledWith.split("?")[1] ?? "");
    expect(query.get("tab")).toBe("three");
    expect(query.get("league")).toBe("club");
  });

  it("switching to the default tab preserves unrelated params", () => {
    setSearchParams("setId=abc&tab=two");
    render(<Harness initialParam="two" />);
    fireEvent.click(screen.getByRole("tab", { name: "One" }));
    const calledWith = mockReplace.mock.calls[0]?.[0] as string;
    const query = new URLSearchParams(calledWith.split("?")[1] ?? "");
    expect(query.get("tab")).toBeNull();
    expect(query.get("setId")).toBe("abc");
  });

  it("ArrowRight selects the next tab", () => {
    render(<Harness initialParam={null} />);
    fireEvent.keyDown(screen.getByRole("tab", { name: "One" }), {
      key: "ArrowRight",
    });
    expect(mockReplace).toHaveBeenLastCalledWith("/test-page?tab=two", {
      scroll: false,
    });
  });

  it("ArrowLeft wraps from the first tab to the last", () => {
    render(<Harness initialParam={null} />);
    fireEvent.keyDown(screen.getByRole("tab", { name: "One" }), {
      key: "ArrowLeft",
    });
    expect(mockReplace).toHaveBeenLastCalledWith("/test-page?tab=three", {
      scroll: false,
    });
  });

  it("End jumps to the last tab", () => {
    render(<Harness initialParam={null} />);
    fireEvent.keyDown(screen.getByRole("tab", { name: "One" }), { key: "End" });
    expect(mockReplace).toHaveBeenLastCalledWith("/test-page?tab=three", {
      scroll: false,
    });
  });

  it("Home jumps back to the first tab (drops the param)", () => {
    render(<Harness initialParam="three" />);
    fireEvent.keyDown(screen.getByRole("tab", { name: "Three" }), { key: "Home" });
    expect(mockReplace).toHaveBeenLastCalledWith("/test-page", { scroll: false });
  });
});
