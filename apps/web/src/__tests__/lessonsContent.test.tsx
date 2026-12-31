import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";

import { priceForLesson } from "@swim-app/shared";

import { formatPrice } from "../lib/formatPrice";
import LessonsContent from "../content/LessonsContent";

describe("LessonsContent", () => {
  it("has no placeholder text", () => {
    const { container } = render(<LessonsContent isAuthenticatedParent={false} />);
    expect(container.textContent).not.toMatch(/\[|\]/);
  });

  it("shows one price table with rate card prices and Not offered for the rest", () => {
    render(<LessonsContent isAuthenticatedParent={false} />);
    const table = screen.getByRole("table");
    expect(
      within(table).getAllByRole("columnheader").map((header) => header.textContent),
    ).toEqual(["Swimmers", "30 min", "45 min", "60 min"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(
      rows.map((row) => [
        within(row).getByRole("rowheader").textContent,
        ...within(row).getAllByRole("cell").map((cell) => cell.textContent),
      ]),
    ).toEqual([
      ["1 swimmer", "$60", "$90", "$120"],
      ["2 siblings", "Not offered", "$120", "$160"],
      ["3 siblings", "Not offered", "Not offered", "$216"],
      ["4 siblings*", "Not offered", "Not offered", "$288"],
    ]);
  });

  it("sums up lessons at a glance with the rate card price", () => {
    render(<LessonsContent isAuthenticatedParent={false} />);
    expect(screen.getAllByRole("definition").map((row) => row.textContent)).toEqual([
      "Your home pool or a nearby community pool in Irvine",
      "30, 45 or 60 minutes",
      "Ages 3 to 99, every level",
      `From ${formatPrice(priceForLesson(30, 1))} for a 30-minute lesson`,
    ]);
  });

  it("lists the gear in the closing box", () => {
    render(<LessonsContent isAuthenticatedParent={false} />);
    const box = screen.getByRole("heading", { name: "Ready to get in the water?" }).closest("section");
    expect(within(box!).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Training swimsuit",
      "Goggles",
      "Kickboard",
      "Fins",
      "Towel",
    ]);
  });

  it("shows four questions from the FAQ and links to the rest", () => {
    const { container } = render(<LessonsContent isAuthenticatedParent={false} />);
    expect(
      Array.from(container.querySelectorAll("summary"), (summary) => summary.textContent),
    ).toEqual([
      "Where are lessons held?",
      "What should I bring?",
      "What ages and levels do you teach?",
      "When do you teach?",
    ]);
    expect(screen.getByRole("link", { name: "See all questions" })).toHaveAttribute("href", "/faq");
    expect(screen.getByRole("link", { name: "FAQ has the full list" })).toHaveAttribute(
      "href",
      "/faq#faq-bring",
    );
  });

  it.each([
    [false, "/signup"],
    [true, "/dashboard/book"],
  ])("book links work when signed in as a parent is %s", (isAuthenticatedParent, href) => {
    render(<LessonsContent isAuthenticatedParent={isAuthenticatedParent} />);
    const links = screen.getAllByRole("link", { name: /Book a lesson/ });
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toHaveAttribute("href", href);
  });
});
