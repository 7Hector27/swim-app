import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import FaqContent from "../content/FaqContent/FaqContent";
import FaqSection from "../content/HomepageContent/FaqSection";
import {
  FAQ_CATEGORIES,
  FAQ_ITEMS,
  HOMEPAGE_FAQ_ORDER,
  faqAnchorFor,
  getFaqItemsByCategory,
  getHomepageFaqItems,
} from "../content/HomepageContent/faqItems";

let reportVisible: (anchor: string, isIntersecting: boolean) => void;

vi.stubGlobal(
  "IntersectionObserver",
  class {
    constructor(callback: (entries: unknown[]) => void) {
      reportVisible = (anchor, isIntersecting) =>
        callback([{ target: document.getElementById(anchor), isIntersecting }]);
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

describe("FAQ data model", () => {
  it("every id listed in HOMEPAGE_FAQ_ORDER points at an onHomepage item", () => {
    const byId = new Map(FAQ_ITEMS.map((item) => [item.id, item]));
    for (const id of HOMEPAGE_FAQ_ORDER) {
      const item = byId.get(id);
      expect(item, `HOMEPAGE_FAQ_ORDER references unknown id ${id}`).toBeDefined();
      expect(item?.onHomepage, `${id} must be onHomepage`).toBe(true);
    }
  });

  it("every onHomepage item appears in HOMEPAGE_FAQ_ORDER", () => {
    const flagged = FAQ_ITEMS.filter((item) => item.onHomepage).map((item) => item.id);
    expect([...flagged].sort()).toEqual([...HOMEPAGE_FAQ_ORDER].sort());
  });

  it("every item has a known category", () => {
    for (const item of FAQ_ITEMS) {
      expect(FAQ_CATEGORIES).toContain(item.category);
    }
  });

  it("item ids are unique", () => {
    const ids = FAQ_ITEMS.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("no answer prose contains em dashes", () => {
    // Guard against the project-wide "no em dash in user-facing copy" rule
    // slipping back into the FAQ.
    for (const item of FAQ_ITEMS) {
      expect(item.question).not.toMatch(/\u2014/);
    }
  });
});

describe("Homepage FaqSection", () => {
  it("renders exactly the 5 HOMEPAGE_FAQ_ORDER questions in order", () => {
    const { container } = render(<FaqSection />);

    const summaries = Array.from(container.querySelectorAll("details > summary"));
    const questionTexts = summaries.map((summary) => summary.textContent?.trim() ?? "");

    const expectedQuestions = getHomepageFaqItems().map((item) => item.question);
    expect(expectedQuestions).toHaveLength(5);
    expect(summaries).toHaveLength(5);
    for (let index = 0; index < expectedQuestions.length; index++) {
      expect(questionTexts[index]).toContain(expectedQuestions[index] ?? "");
    }
  });

  it("links to /faq via a See all questions button", () => {
    render(<FaqSection />);
    const link = screen.getByRole("link", { name: /see all questions/i });
    expect(link).toHaveAttribute("href", "/faq");
  });

  it("renders the FAQ eyebrow and the Frequently asked questions heading", () => {
    render(<FaqSection />);
    expect(screen.getByText("FAQ")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: /frequently asked questions/i }),
    ).toBeInTheDocument();
  });

  it("drops the no-shows refund line from the cancellation answer", () => {
    render(<FaqSection />);
    expect(screen.queryByText(/no-shows go back to your balance/i)).toBeNull();
  });
});

describe("/faq FaqContent", () => {
  it("renders every FAQ item, grouped under each non-empty category", () => {
    render(<FaqContent isAuthenticatedParent={false} />);

    const groups = getFaqItemsByCategory();
    for (const { category, items } of groups) {
      const heading = screen.getByRole("heading", { level: 2, name: category });
      const section = heading.closest("section");
      expect(section).not.toBeNull();
      for (const item of items) {
        const found = within(section as HTMLElement).getByText(item.question);
        expect(found).toBeInTheDocument();
      }
    }
  });

  it("renders a category chip for every rendered group, each anchored at #category-slug", () => {
    render(<FaqContent isAuthenticatedParent={false} />);

    // Chips on phones, a sticky list with question counts on wider screens.
    const [chips, sideList] = screen.getAllByRole("navigation", { name: "FAQ topics" });
    const groups = getFaqItemsByCategory();
    for (const { category, items } of groups) {
      const chip = within(chips!).getByRole("link", { name: category });
      expect(chip).toHaveAttribute("href", `#${faqAnchorFor(category)}`);
      const listLink = within(sideList!).getByRole("link", {
        name: `${category} ${items.length} ${items.length === 1 ? "question" : "questions"}`,
      });
      expect(listLink).toHaveAttribute("href", `#${faqAnchorFor(category)}`);
      // The section it targets must exist with that id.
      expect(document.getElementById(faqAnchorFor(category))).not.toBeNull();
    }
  });

  it("highlights the topic in view", () => {
    render(<FaqContent isAuthenticatedParent={false} />);
    const current = () =>
      document.querySelector("nav [aria-current='true']")?.getAttribute("href");
    expect(current()).toBe("#category-lessons");

    act(() => reportVisible("category-progress", true));
    expect(current()).toBe("#category-progress");
    // Between two topics nothing is in view, so the last one stays highlighted.
    act(() => reportVisible("category-progress", false));
    expect(current()).toBe("#category-progress");

    // A clicked topic wins over what passes by during the jump to it.
    const now = vi.spyOn(performance, "now").mockReturnValue(10_000);
    fireEvent.click(screen.getByRole("link", { name: "Getting ready 1 question" }));
    act(() => reportVisible("category-lessons", true));
    expect(current()).toBe("#category-getting-ready");
    now.mockReturnValue(12_000);
    act(() => reportVisible("category-lessons", true));
    expect(current()).toBe("#category-lessons");
    now.mockRestore();
  });

  it.each([
    [false, "/signup"],
    [true, "/dashboard/book"],
  ])("closes with the contact box, signed in as a parent: %s", (isAuthenticatedParent, href) => {
    render(<FaqContent isAuthenticatedParent={isAuthenticatedParent} />);
    const box = screen.getByRole("heading", { name: "Still have questions?" }).closest("section");
    expect(within(box!).getByText("Contact me.")).toBeInTheDocument();
    expect(within(box!).getByRole("link", { name: /Book a lesson/ })).toHaveAttribute("href", href);
  });

  it("renders the h1 and subhead copy", () => {
    render(<FaqContent isAuthenticatedParent={false} />);
    expect(
      screen.getByRole("heading", { level: 1, name: /frequently asked questions/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/everything about lessons, pricing, progress and getting ready/i),
    ).toBeInTheDocument();
  });

  it("renders the lesson lengths grid inside the How long is a lesson answer", () => {
    render(<FaqContent isAuthenticatedParent={false} />);
    const table = screen.getByRole("table", {
      name: /which lesson lengths work for which group sizes/i,
    });
    expect(table).toBeInTheDocument();
    // 4-swimmer by 60 min is the "by arrangement" state; the legend
    // carries the first-person approval wording.
    expect(
      screen.getByText(/by arrangement, requires my approval/i),
    ).toBeInTheDocument();
    // The 4-sibling 60-minute cell shows the shared-rate price,
    // addressable by the aria-label that includes "by arrangement".
    expect(
      screen.getByLabelText(
        /4 swimmers, 60 minutes, .+, by arrangement, requires my approval/i,
      ),
    ).toBeInTheDocument();
  });

  it("group lessons answer points at the length question instead of duplicating the lengths grid", () => {
    render(<FaqContent isAuthenticatedParent={false} />);
    // One lengths grid on the page, not two.
    expect(
      screen.getAllByRole("table", {
        name: /which lesson lengths work for which group sizes/i,
      }),
    ).toHaveLength(1);
    expect(
      screen.getByText(
        /for which lengths work at each size, see .how long is a lesson\?. above/i,
      ),
    ).toBeInTheDocument();
  });

  it("renders the simplified sibling pricing table inside the group lessons answer", () => {
    render(<FaqContent isAuthenticatedParent={false} />);
    const caption = screen.getByText(/family lesson pricing/i);
    const table = caption.closest("table");
    expect(table).not.toBeNull();
    const scoped = within(table as HTMLElement);

    // Three columns, package columns removed.
    expect(scoped.getByText("Swimmers")).toBeInTheDocument();
    expect(scoped.getByText("Per hour")).toBeInTheDocument();
    expect(scoped.getByText("Per swimmer")).toBeInTheDocument();
    expect(scoped.queryByText(/10 hours/i)).toBeNull();
    expect(scoped.queryByText(/20 hours/i)).toBeNull();

    // Rows exist for every swimmer count labelled in FAQ_PRICING_ROWS.
    expect(scoped.getByText("1 swimmer")).toBeInTheDocument();
    expect(scoped.getByText("2 siblings")).toBeInTheDocument();
    expect(scoped.getByText("3 siblings")).toBeInTheDocument();
    expect(scoped.getByText("4 siblings")).toBeInTheDocument();

    // Whole-dollar formatter: no cent portions in the rendered cells.
    expect(scoped.queryAllByText(/\$\d[\d,]*\.\d{2}/)).toHaveLength(0);

    // Sibling per-swimmer cells are tinted with the success color; the
    // 1-swimmer baseline row keeps the default text color.
    const siblingRow = scoped.getByText("2 siblings").closest("tr");
    expect(siblingRow).not.toBeNull();
    const siblingPerSwimmer = (siblingRow as HTMLElement).querySelectorAll("td")[2];
    expect(siblingPerSwimmer?.className).toMatch(/text-success/);

    const baselineRow = scoped.getByText("1 swimmer").closest("tr");
    expect(baselineRow).not.toBeNull();
    const baselinePerSwimmer = (baselineRow as HTMLElement).querySelectorAll("td")[2];
    expect(baselinePerSwimmer?.className ?? "").not.toMatch(/text-success/);
  });

  it("the group lessons answer links the package savings to /pricing", () => {
    render(<FaqContent isAuthenticatedParent={false} />);
    expect(screen.getByText(/save 10% or 20%/i)).toBeInTheDocument();
    expect(
      screen.getByText(/with a cannonball or deep end package/i),
    ).toBeInTheDocument();
    // /pricing link appears twice on /faq (homepage cost + group lessons);
    // one of them must sit next to the Save tag.
    const packageSentence = screen
      .getByText(/with a cannonball or deep end package/i)
      .closest("p");
    expect(packageSentence).not.toBeNull();
    const link = within(packageSentence as HTMLElement).getByRole("link", {
      name: /see full pricing/i,
    });
    expect(link).toHaveAttribute("href", "/pricing");
  });
});

describe("Homepage FaqSection — lengths grid", () => {
  it("never renders the lesson lengths grid on the homepage", () => {
    render(<FaqSection />);
    expect(
      screen.queryByRole("table", {
        name: /which lesson lengths work for which group sizes/i,
      }),
    ).toBeNull();
  });
});
