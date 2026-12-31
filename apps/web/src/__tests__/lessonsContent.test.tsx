import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";

import LessonsContent from "../content/LessonsContent";

describe("LessonsContent", () => {
  it("has no placeholder text", () => {
    const { container } = render(<LessonsContent isAuthenticatedParent={false} />);
    expect(container.textContent).not.toMatch(/\[|\]/);
  });

  it("lists rate card prices only for the group sizes that can book each length", () => {
    render(<LessonsContent isAuthenticatedParent={false} />);
    const pricesFor = (heading: string) => {
      const card = screen.getByRole("heading", { name: heading }).closest("article");
      return within(card!).getAllByRole("listitem").map((item) => item.textContent);
    };
    expect(pricesFor("30 minutes")).toEqual(["1 swimmer$60"]);
    expect(pricesFor("45 minutes")).toEqual(["1 swimmer$90", "2 siblings$120"]);
    expect(pricesFor("60 minutes")).toEqual([
      "1 swimmer$120",
      "2 siblings$160",
      "3 siblings$216",
      "4 siblings*$288",
    ]);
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
