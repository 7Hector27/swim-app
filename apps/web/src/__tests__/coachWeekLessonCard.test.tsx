import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

import CoachWeekLessonCard from "@/components/CoachWeekLessonCard";
import type { CoachScheduleLessonItem } from "@swim-app/shared";

const LESSON_ID = "aaaaaaaa-0000-4000-8000-000000000001";
const SWIMMER_A = "bbbbbbbb-0000-4000-8000-000000000002";
const SWIMMER_B = "cccccccc-0000-4000-8000-000000000003";

// 4:00 PM PDT on 2026-06-01 → 23:00 UTC
const STARTS_AT = "2026-06-01T23:00:00.000Z";

function makeItem(
  overrides: Partial<CoachScheduleLessonItem["lesson"]> = {},
): CoachScheduleLessonItem {
  return {
    type: "lesson",
    householdId: "dddddddd-0000-4000-8000-000000000004",
    locationName: "Egret Park",
    isHomePool: false,
    locationAddress: "1 Egret Way",
    locationCity: "Riverside",
    locationState: "CA",
    locationZip: "92501",
    lesson: {
      id: LESSON_ID,
      householdId: "dddddddd-0000-4000-8000-000000000004",
      locationId: "eeeeeeee-0000-4000-8000-000000000005",
      startsAt: STARTS_AT,
      durationMinutes: 30,
      type: "private",
      status: "approved",
      swimmers: [{ swimmerId: SWIMMER_A, firstName: "Mia", lastName: "K", clubName: null }],
      expiresAt: null,
      approvedAt: STARTS_AT,
      declinedAt: null,
      declineReason: null,
      movedAt: null,
      previousStartsAt: null,
      createdAt: STARTS_AT,
      ...overrides,
    },
  };
}

function renderCard(
  item: CoachScheduleLessonItem,
  { topPx = 0, heightPx = 80 }: { topPx?: number; heightPx?: number } = {},
) {
  return render(<CoachWeekLessonCard item={item} topPx={topPx} heightPx={heightPx} />);
}

// ── sched5 block rules ──────────────────────────────────────────────────────
//
// Flat 4 px-radius tile. Content: swimmer name (bold, truncate), time range
// (accent color for lessons / pending for requests), pool name on a third
// line only when the lesson is 1 hr or longer. No ":00" on round hours.
// Shared AM/PM collapses to a single trailing suffix on neither end (the
// grid is narrow, so "4 to 4:30 PM" was shortened to "4 to 4:30").

describe("CoachWeekLessonCard — content", () => {
  it("renders the swimmer name and the compact time range (no ':00', no shared AM/PM)", () => {
    renderCard(makeItem());
    expect(screen.getByText("Mia")).toBeInTheDocument();
    expect(screen.getByText("4 to 4:30")).toBeInTheDocument();
  });

  it("joins multiple swimmer first names with ' & '", () => {
    const item = makeItem({
      type: "family",
      swimmers: [
        { swimmerId: SWIMMER_A, firstName: "Mia", lastName: "K", clubName: null },
        { swimmerId: SWIMMER_B, firstName: "Theo", lastName: "K", clubName: null },
      ],
      durationMinutes: 60,
    });
    renderCard(item);
    expect(screen.getByText("Mia & Theo")).toBeInTheDocument();
  });

  it("shows the pool name only when the lesson is 1 hour or longer", () => {
    // 30-min lesson: no pool line
    renderCard(makeItem({ durationMinutes: 30 }));
    expect(screen.queryByText("Egret Park")).toBeNull();

    // 45-min lesson: still under the threshold
    renderCard(makeItem({ durationMinutes: 45 }));
    expect(screen.queryByText("Egret Park")).toBeNull();

    // 60-min lesson: pool line appears
    renderCard(makeItem({ durationMinutes: 60 }));
    expect(screen.getByText("Egret Park")).toBeInTheDocument();
  });

  it("formats the time span across AM and PM boundaries with both suffixes", () => {
    // 11:30 AM PDT → 18:30 UTC → 1 hr lesson ending 12:30 PM
    const item = makeItem({ startsAt: "2026-06-01T18:30:00.000Z", durationMinutes: 60 });
    renderCard(item);
    expect(screen.getByText("11:30 AM to 12:30 PM")).toBeInTheDocument();
  });
});

describe("CoachWeekLessonCard — card link", () => {
  it("renders a stretched link that covers the tile and points at the lesson page", () => {
    renderCard(makeItem());
    const openLink = screen.getByRole("link", { name: /Open lesson\.?$/ });
    expect(openLink).toHaveAttribute("href", `/coach/lessons/${LESSON_ID}`);
  });

  it("includes the swimmer, time, and pool in the open-lesson aria-label", () => {
    renderCard(makeItem());
    const openLink = screen.getByRole("link", { name: /Open lesson\.?$/ });
    const label = openLink.getAttribute("aria-label") ?? "";
    expect(label).toContain("Mia");
    expect(label).toContain("4 to 4:30");
    expect(label).toContain("Egret Park");
  });
});

describe("CoachWeekLessonCard — pending (needs approval) indicator", () => {
  it("renders the '· Request' time-line indicator for a pending lesson", () => {
    renderCard(makeItem({ status: "pending" }));
    expect(screen.getByText(/· Request/)).toBeInTheDocument();
  });

  it("does not render the Request indicator for an approved lesson", () => {
    renderCard(makeItem({ status: "approved" }));
    expect(screen.queryByText(/· Request/)).toBeNull();
  });
});

describe("CoachWeekLessonCard — flat tile styling (sched5)", () => {
  it("has a 3 px left bar in the accent color for approved lessons", () => {
    const { container } = renderCard(makeItem());
    const article = container.querySelector("article");
    const inlineStyle = article?.getAttribute("style") ?? "";
    expect(inlineStyle).toContain("3px solid var(--color-accent)");
    // Soft tint = accent mixed into the card surface.
    expect(inlineStyle).toContain("var(--color-accent) 24%");
  });

  it("switches the left bar + fill to the pending tokens for a request", () => {
    const { container } = renderCard(makeItem({ status: "pending" }));
    const article = container.querySelector("article");
    const inlineStyle = article?.getAttribute("style") ?? "";
    expect(inlineStyle).toContain("3px solid var(--color-pending-border)");
    expect(inlineStyle).toContain("var(--color-pending-border) 20%");
  });
});

describe("CoachWeekLessonCard — anonymized (deleted-family) row", () => {
  const ANONYMIZED_AT = "2026-05-28T00:00:00.000Z";

  it("renders 'Deleted family' in place of the swimmer list", () => {
    renderCard(
      makeItem({
        status: "canceled",
        swimmers: [],
        anonymizedAt: ANONYMIZED_AT,
      }),
    );
    expect(screen.getByText("Deleted family")).toBeInTheDocument();
    expect(screen.queryByText("No swimmers")).toBeNull();
  });

  it("renders the muted visual (line-through swimmer name + opacity) instead of a Canceled chip", () => {
    const { container } = renderCard(
      makeItem({
        status: "canceled",
        swimmers: [],
        anonymizedAt: ANONYMIZED_AT,
      }),
    );
    expect(screen.queryByText("Canceled")).toBeNull();
    const article = container.querySelector("article");
    expect(article?.className).toContain("opacity-70");
    const nameEl = screen.getByText("Deleted family");
    expect(nameEl.className).toContain("line-through");
  });
});
