import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";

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
    render(<FaqContent />);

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
    render(<FaqContent />);

    const nav = screen.getByRole("navigation", { name: /faq categories/i });
    const groups = getFaqItemsByCategory();
    for (const { category } of groups) {
      const link = within(nav).getByRole("link", { name: category });
      expect(link).toHaveAttribute("href", `#${faqAnchorFor(category)}`);
      // The section it targets must exist with that id.
      expect(document.getElementById(faqAnchorFor(category))).not.toBeNull();
    }
  });

  it("renders the h1 and subhead copy", () => {
    render(<FaqContent />);
    expect(
      screen.getByRole("heading", { level: 1, name: /frequently asked questions/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/everything about lessons, pricing, progress and getting ready/i),
    ).toBeInTheDocument();
  });
});
