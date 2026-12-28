import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";

import AuthShell from "@/components/AuthShell/AuthShell";

const BASE_PROPS = {
  title: "Welcome back.",
  subtitle: "Sign in to continue.",
  cardSize: "sm" as const,
};

describe("AuthShell", () => {
  it("renders the title, subtitle, and children", () => {
    render(
      <AuthShell {...BASE_PROPS}>
        <button>Sign in</button>
      </AuthShell>,
    );
    expect(
      screen.getByRole("heading", { name: "Welcome back." }),
    ).toBeInTheDocument();
    expect(screen.getByText("Sign in to continue.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });

  it("renders decorative water layers as aria-hidden and not in the a11y tree", () => {
    const { container } = render(
      <AuthShell {...BASE_PROPS}>
        <div>content</div>
      </AuthShell>,
    );
    const water = container.querySelector('[data-testid="auth-shell-water"]');
    expect(water).not.toBeNull();
    expect(water).toHaveAttribute("aria-hidden", "true");
  });

  it("marks the card ring span as aria-hidden", () => {
    const { container } = render(
      <AuthShell {...BASE_PROPS}>
        <div>content</div>
      </AuthShell>,
    );
    // The card ring is the only <span aria-hidden="true"> on the page: the
    // water layers and droplets inside AuthHeroWater inherit aria-hidden
    // from the wrapper and don't set it themselves.
    const hiddenSpans = container.querySelectorAll('span[aria-hidden="true"]');
    expect(hiddenSpans).toHaveLength(1);
  });

  it("server renders title, subtitle, and children (works without JS)", () => {
    const html = renderToStaticMarkup(
      <AuthShell {...BASE_PROPS}>
        <span>Form slot</span>
      </AuthShell>,
    );
    expect(html).toContain("Welcome back.");
    expect(html).toContain("Sign in to continue.");
    expect(html).toContain("Form slot");
  });
});
