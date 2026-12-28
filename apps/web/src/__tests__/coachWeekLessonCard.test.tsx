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

// ── Still-existing behavior ──────────────────────────────────────────────────
//
// The sched3 rewrite reduced the week card to a thin positioned tile. These
// tests cover what still ships: time-span text, swimmer names, location,
// the card link, the Needs-approval / Request visual, and the anonymized
// Deleted-family fallback.
//
// The old "Evaluate inside the week card" (direct link + popup menu)
// behavior is intentionally gone — Evaluate now lives on the day-view
// row only. Those tests are covered in coachScheduleLesson.test.tsx
// against CoachLessonRow and have been dropped here.
//
// The old separate "Canceled" chip also no longer renders — canceled rows
// are visually muted (opacity + line-through) instead of carrying a chip.
// The muted-visual test below replaces the chip assertion.

describe("CoachWeekLessonCard — content", () => {
  it("renders the time span with a single AM/PM suffix for a same-period lesson", () => {
    renderCard(makeItem());
    expect(screen.getByText(/4 to 4:30 PM/)).toBeInTheDocument();
  });

  it("renders the swimmer first names joined with ' & ' and the pool name at tall heights", () => {
    const item = makeItem({
      type: "family",
      swimmers: [
        { swimmerId: SWIMMER_A, firstName: "Mia", lastName: "K", clubName: null },
        { swimmerId: SWIMMER_B, firstName: "Theo", lastName: "K", clubName: null },
      ],
    });
    renderCard(item, { heightPx: 96 });
    expect(screen.getByText("Mia & Theo")).toBeInTheDocument();
    expect(screen.getByText("Egret Park")).toBeInTheDocument();
  });

  it("hides the location at short tile heights so the time + name still fit", () => {
    renderCard(makeItem(), { heightPx: 38 });
    expect(screen.queryByText("Egret Park")).toBeNull();
    expect(screen.getByText("Mia")).toBeInTheDocument();
  });

  it("formats the time span across AM and PM boundaries with both suffixes", () => {
    // 11:30 AM PDT → 18:30 UTC
    const item = makeItem({ startsAt: "2026-06-01T18:30:00.000Z", durationMinutes: 60 });
    renderCard(item);
    expect(screen.getByText(/11:30 AM to 12:30 PM/)).toBeInTheDocument();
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
    expect(label).toContain("4 to 4:30 PM");
    expect(label).toContain("Egret Park");
  });
});

describe("CoachWeekLessonCard — pending (needs approval) indicator", () => {
  it("renders the '· Request' time-line indicator for a pending lesson", () => {
    // The new tile replaces the old Needs-approval chip with an inline
    // "· Request" suffix on the time line. Testing on the text content
    // of the time element keeps the assertion robust to CSS tweaks.
    renderCard(makeItem({ status: "pending" }));
    expect(screen.getByText(/· Request/)).toBeInTheDocument();
  });

  it("does not render the Request indicator for an approved lesson", () => {
    renderCard(makeItem({ status: "approved" }));
    expect(screen.queryByText(/· Request/)).toBeNull();
  });
});

describe("CoachWeekLessonCard — anonymized (deleted-family) row", () => {
  // Household deletion anonymizes the lesson (swimmers=[], anonymizedAt
  // set, status flipped to canceled). The tile must show "Deleted family"
  // in place of a swimmer list and render with the muted visual.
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
    // No Canceled chip in the new UI; the muting lives on the article
    // tile itself + the swimmer-name span.
    expect(screen.queryByText("Canceled")).toBeNull();
    const article = container.querySelector("article");
    expect(article?.className).toContain("opacity-70");
    const nameEl = screen.getByText("Deleted family");
    expect(nameEl.className).toContain("line-through");
  });
});
