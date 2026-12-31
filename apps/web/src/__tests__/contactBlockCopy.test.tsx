import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import ContactBlock from "../components/ContactBlock/ContactBlock";
import { siteLinks } from "../lib/siteLinks";

describe("ContactBlock", () => {
  const originalClipboard = Object.getOwnPropertyDescriptor(
    globalThis.navigator,
    "clipboard",
  );

  afterEach(() => {
    if (originalClipboard) {
      Object.defineProperty(globalThis.navigator, "clipboard", originalClipboard);
    } else {
      delete (globalThis.navigator as { clipboard?: unknown }).clipboard;
    }
    vi.restoreAllMocks();
  });

  describe("Email pill — copy path", () => {
    beforeEach(() => {
      Object.defineProperty(globalThis.navigator, "clipboard", {
        configurable: true,
        value: { writeText: vi.fn().mockResolvedValue(undefined) },
      });
    });

    it("copies the email address and announces Copied to screen readers", async () => {
      render(<ContactBlock />);

      const button = screen.getByRole("button", {
        name: `${siteLinks.email}, copy Coach Jason's email address`,
      });

      await act(async () => {
        fireEvent.click(button);
      });

      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(siteLinks.email);
      expect(screen.getByRole("status")).toHaveTextContent(
        "Email address copied to clipboard",
      );
      expect(screen.getByTestId("copied-icon")).toBeInTheDocument();
    });

    it("clears the Copied announcement after the confirmation delay", async () => {
      vi.useFakeTimers();
      try {
        render(<ContactBlock />);
        const button = screen.getByRole("button", {
          name: `${siteLinks.email}, copy Coach Jason's email address`,
        });

        await act(async () => {
          fireEvent.click(button);
          await Promise.resolve();
        });
        expect(screen.getByRole("status")).toHaveTextContent(/copied/i);

        await act(async () => {
          await vi.advanceTimersByTimeAsync(2000);
        });
        await waitFor(() =>
          expect(screen.getByRole("status")).toHaveTextContent(""),
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it("renders the full email address inside the button", () => {
      render(<ContactBlock />);
      const button = screen.getByRole("button", {
        name: `${siteLinks.email}, copy Coach Jason's email address`,
      });
      expect(button).toHaveTextContent(siteLinks.email);
    });
  });

  describe("Email pill — fallback when clipboard is unavailable", () => {
    beforeEach(() => {
      Object.defineProperty(globalThis.navigator, "clipboard", {
        configurable: true,
        value: undefined,
      });
    });

    it("selects the email address text so the user can copy it manually", async () => {
      const addRange = vi.fn();
      const removeAllRanges = vi.fn();
      vi.spyOn(window, "getSelection").mockReturnValue({
        addRange,
        removeAllRanges,
      } as unknown as Selection);

      render(<ContactBlock />);
      const button = screen.getByRole("button", {
        name: `${siteLinks.email}, copy Coach Jason's email address`,
      });

      await act(async () => {
        fireEvent.click(button);
      });

      expect(removeAllRanges).toHaveBeenCalled();
      expect(addRange).toHaveBeenCalledTimes(1);
      const range = addRange.mock.calls[0]?.[0] as Range;
      expect(range).toBeInstanceOf(Range);
      expect(range.toString()).toBe(siteLinks.email);
      expect(screen.getByRole("status")).toHaveTextContent("");
    });
  });

  describe("Phone and Instagram pills", () => {
    it("phone pill uses a tel: href with Coach Jason's aria-label", () => {
      render(<ContactBlock />);
      const phone = screen.getByRole("link", {
        name: `${siteLinks.phone.display}, call Coach Jason`,
      });
      expect(phone).toHaveAttribute("href", `tel:${siteLinks.phone.tel}`);
    });

    it("Instagram pill opens in a new tab with Coach Jason's aria-label", () => {
      render(<ContactBlock />);
      const ig = screen.getByRole("link", {
        name: /^Instagram, message Coach Jason/,
      });
      expect(ig).toHaveAttribute("href", siteLinks.instagram.url);
      expect(ig).toHaveAttribute("target", "_blank");
      expect(ig).toHaveAttribute("rel", expect.stringContaining("noopener"));
    });
  });

  describe("Lead-in prompt", () => {
    it("renders the prompt when provided", () => {
      render(<ContactBlock prompt="Still have questions? Contact me." />);
      expect(
        screen.getByText("Still have questions? Contact me."),
      ).toBeInTheDocument();
    });

    it("uses the page text color by default and the navy-section color with onDark", () => {
      const prompt = "Still have questions? Contact me.";
      const { rerender } = render(<ContactBlock prompt={prompt} />);
      expect(screen.getByText(prompt)).toHaveClass("text-text-secondary");
      rerender(<ContactBlock prompt={prompt} onDark />);
      expect(screen.getByText(prompt)).toHaveClass("text-text-secondary-on-section");
      expect(screen.getByText(prompt)).not.toHaveClass("text-text-secondary");
    });

    it("omits the prompt when not provided", () => {
      render(<ContactBlock />);
      expect(screen.queryByText(/still have questions/i)).toBeNull();
    });
  });
});
