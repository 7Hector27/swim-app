import { vi, describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/components/ConfirmDialog", () => ({
  default: () => <div data-testid="confirm-dialog" />,
}));
vi.mock("@/components/LessonStatusBadge", () => ({
  default: () => null,
}));
vi.mock("@/components/CoachLessonRow/actions", () => ({
  approveLessonAction: vi.fn().mockResolvedValue({ status: "idle" }),
  declineLessonAction: vi.fn().mockResolvedValue({ status: "idle" }),
}));

import CoachLessonRow from "@/components/CoachLessonRow";
import type { CoachScheduleLessonItem } from "@swim-app/shared";

const LESSON_ID = "aaaaaaaa-0000-4000-8000-000000000001";
const SWIMMER_A_ID = "bbbbbbbb-0000-4000-8000-000000000002";
const SWIMMER_B_ID = "cccccccc-0000-4000-8000-000000000003";
const STARTS_AT = "2025-06-01T17:00:00.000Z"; // 10:00 AM PDT

const privateItem: CoachScheduleLessonItem = {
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
    swimmers: [
      { swimmerId: SWIMMER_A_ID, firstName: "Morgan", lastName: "Lee", clubName: null },
    ],
    expiresAt: null,
    approvedAt: STARTS_AT,
    declinedAt: null,
    declineReason: null,
    movedAt: null,
    previousStartsAt: null,
    createdAt: STARTS_AT,
  },
};

const familyItem: CoachScheduleLessonItem = {
  ...privateItem,
  lesson: {
    ...privateItem.lesson,
    type: "family",
    swimmers: [
      { swimmerId: SWIMMER_A_ID, firstName: "Morgan", lastName: "Lee", clubName: "NCAP" },
      { swimmerId: SWIMMER_B_ID, firstName: "Timmy", lastName: "Lee", clubName: "Dolphins SC" },
    ],
  },
};

function renderRow(item: CoachScheduleLessonItem) {
  render(<CoachLessonRow item={item} />);
}

describe("CoachLessonRow — club name on schedule", () => {
  it("shows no club line when swimmer has no club", () => {
    renderRow(privateItem);
    expect(screen.queryByText(/NCAP/)).toBeNull();
  });

  it("shows club name when swimmer has a club", () => {
    const withClub: CoachScheduleLessonItem = {
      ...privateItem,
      lesson: {
        ...privateItem.lesson,
        swimmers: [
          { swimmerId: SWIMMER_A_ID, firstName: "Morgan", lastName: "Lee", clubName: "NCAP" },
        ],
      },
    };
    renderRow(withClub);
    expect(screen.getByText("NCAP")).toBeInTheDocument();
    expect(screen.queryByText(/Morgan \(NCAP\)/)).toBeNull();
    expect(screen.getByText("Morgan")).toBeInTheDocument();
    expect(screen.getByText(/30 min/)).toBeInTheDocument();
  });

  it("shows both club names for a family lesson with different clubs", () => {
    renderRow(familyItem);
    expect(screen.getByText(/NCAP/)).toBeInTheDocument();
    expect(screen.getByText(/Dolphins SC/)).toBeInTheDocument();
  });

  it("does not duplicate a club when two swimmers share the same club", () => {
    const sharedClub: CoachScheduleLessonItem = {
      ...privateItem,
      lesson: {
        ...privateItem.lesson,
        type: "family",
        swimmers: [
          { swimmerId: SWIMMER_A_ID, firstName: "Morgan", lastName: "Lee", clubName: "NCAP" },
          { swimmerId: SWIMMER_B_ID, firstName: "Timmy", lastName: "Lee", clubName: "NCAP" },
        ],
      },
    };
    renderRow(sharedClub);
    const clubEls = screen.getAllByText(/NCAP/);
    expect(clubEls).toHaveLength(1);
  });
});

describe("CoachLessonRow — Evaluate links", () => {
  it("renders an Evaluate link for a private lesson that carries ?lessonId=<id>", () => {
    // ADR 022 addendum: Evaluate from a lesson row deep-links the
    // evaluate page with the lesson id so the saved session is linked.
    renderRow(privateItem);
    const link = screen.getByRole("link", { name: "Evaluate Morgan" });
    expect(link).toHaveAttribute(
      "href",
      `/coach/swimmers/${SWIMMER_A_ID}/evaluate?lessonId=${LESSON_ID}`,
    );
  });

  it("renders a single Evaluate link for a family lesson, naming each swimmer in the aria-label", () => {
    renderRow(familyItem);
    const links = screen.getAllByRole("link", { name: /Evaluate/ });
    const evaluateLinks = links.filter((link) => link.textContent === "Evaluate");
    expect(evaluateLinks).toHaveLength(1);
    const [link] = evaluateLinks;
    expect(link).toHaveAttribute("aria-label", "Evaluate Morgan and Timmy");
    expect(link).toHaveAttribute(
      "href",
      `/coach/swimmers/${SWIMMER_A_ID}/evaluate?lessonId=${LESSON_ID}`,
    );
  });

  it("hides Evaluate links for a canceled lesson", () => {
    const canceledItem: CoachScheduleLessonItem = {
      ...privateItem,
      lesson: { ...privateItem.lesson, status: "canceled" },
    };
    renderRow(canceledItem);
    expect(screen.queryByRole("link", { name: /Evaluate/ })).toBeNull();
  });

  it("hides Evaluate links for a declined lesson", () => {
    const declinedItem: CoachScheduleLessonItem = {
      ...privateItem,
      lesson: { ...privateItem.lesson, status: "declined", declinedAt: STARTS_AT },
    };
    renderRow(declinedItem);
    expect(screen.queryByRole("link", { name: /Evaluate/ })).toBeNull();
  });

  it("shows Evaluate links for approved, completed, and no_show lessons", () => {
    const statuses = ["approved", "completed", "no_show"] as const;
    for (const status of statuses) {
      const { unmount } = render(
        <CoachLessonRow item={{ ...privateItem, lesson: { ...privateItem.lesson, status } }} />,
      );
      expect(screen.getByRole("link", { name: "Evaluate Morgan" })).toBeInTheDocument();
      unmount();
    }
  });

  it("hides Evaluate and shows Approve / Decline for a pending lesson", () => {
    render(
      <CoachLessonRow item={{ ...privateItem, lesson: { ...privateItem.lesson, status: "pending" } }} />,
    );
    expect(screen.queryByRole("link", { name: "Evaluate Morgan" })).toBeNull();
    expect(screen.getByRole("button", { name: /Approve/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Decline/ })).toBeInTheDocument();
  });
});

describe("CoachLessonRow — anonymized (deleted-family) row", () => {
  // Household deletion anonymizes future lessons: swimmers=[], the
  // row flips to status='canceled' and anonymizedAt is set. The day
  // view must show "Deleted family" in place of "No swimmers" and
  // hide Evaluate.
  const ANONYMIZED_AT = "2026-05-28T00:00:00.000Z";
  const anonymizedItem: CoachScheduleLessonItem = {
    ...privateItem,
    householdName: "Deleted family",
    locationName: "Home pool",
    lesson: {
      ...privateItem.lesson,
      status: "canceled",
      swimmers: [],
      anonymizedAt: ANONYMIZED_AT,
      locationSnapshot: "Home pool",
      swimmerCount: 1,
    },
  };

  it("renders 'Deleted family' in place of the swimmer list", () => {
    renderRow(anonymizedItem);
    expect(screen.getByText("Deleted family")).toBeInTheDocument();
    expect(screen.queryByText("No swimmers")).toBeNull();
  });

  it("hides Evaluate for an anonymized row", () => {
    renderRow(anonymizedItem);
    expect(screen.queryByRole("link", { name: /^Evaluate / })).toBeNull();
  });

  it("does not show the Approve/Decline buttons for an anonymized pending-looking row", () => {
    renderRow({
      ...anonymizedItem,
      lesson: { ...anonymizedItem.lesson, status: "pending" },
    });
    expect(screen.queryByRole("button", { name: /Approve/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Decline/ })).toBeNull();
  });

  it("does not render a 'Declined' action-rail label for an anonymized completed row", () => {
    renderRow({
      ...anonymizedItem,
      lesson: { ...anonymizedItem.lesson, status: "completed" },
    });
    expect(screen.queryByText("Declined")).toBeNull();
    expect(screen.queryByRole("link", { name: /^Evaluate / })).toBeNull();
  });

  it("does not render a 'Declined' action-rail label for an anonymized no-show row", () => {
    renderRow({
      ...anonymizedItem,
      lesson: { ...anonymizedItem.lesson, status: "no_show" },
    });
    expect(screen.queryByText("Declined")).toBeNull();
  });
});

describe("CoachLessonRow — Open lesson link", () => {
  it("renders an Open lesson link pointing to the lesson page", () => {
    renderRow(privateItem);
    const link = screen.getByRole("link", { name: "Open lesson" });
    expect(link).toHaveAttribute("href", `/coach/lessons/${LESSON_ID}`);
  });
});

describe("CoachLessonRow — Last Focus (new)", () => {
  // The sched3 rewrite surfaces each swimmer's most recent non-null
  // coaching_priority (plus that session date) in a Last Focus box on the
  // row. Solo lessons render just the priority; family lessons render one
  // line per swimmer with the first-name label. Swimmers with no evals
  // are skipped; the box is hidden when nobody has one.
  it("renders the priority for a solo lesson with lastFocus set", () => {
    const withFocus: CoachScheduleLessonItem = {
      ...privateItem,
      lesson: {
        ...privateItem.lesson,
        swimmers: [
          {
            swimmerId: SWIMMER_A_ID,
            firstName: "Morgan",
            lastName: "Lee",
            clubName: null,
            lastFocus: {
              coachingPriority: "Lead arm out front on right-side breath",
              sessionDate: "2026-05-23",
            },
          },
        ],
      },
    };
    renderRow(withFocus);
    expect(
      screen.getByText("Lead arm out front on right-side breath"),
    ).toBeInTheDocument();
    expect(screen.getByText(/Last focus/i)).toBeInTheDocument();
    expect(screen.getByText(/May 23/)).toBeInTheDocument();
  });

  it("renders one line per swimmer for a family lesson with per-swimmer priorities", () => {
    const familyWithFocus: CoachScheduleLessonItem = {
      ...familyItem,
      lesson: {
        ...familyItem.lesson,
        swimmers: [
          {
            ...familyItem.lesson.swimmers[0]!,
            lastFocus: {
              coachingPriority: "Kick from the hips, not the knees",
              sessionDate: "2026-06-01",
            },
          },
          {
            ...familyItem.lesson.swimmers[1]!,
            lastFocus: {
              coachingPriority: "Streamline off the wall, hold 3 seconds",
              sessionDate: "2026-06-01",
            },
          },
        ],
      },
    };
    renderRow(familyWithFocus);
    expect(
      screen.getByText("Kick from the hips, not the knees"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Streamline off the wall, hold 3 seconds"),
    ).toBeInTheDocument();
  });

  it("shows 'No focus set yet' when the only swimmer on a solo lesson has no priority set", () => {
    // Fix 4: solo lessons used to hide the whole box when the single
    // swimmer had no priority. The box now always paints so the coach
    // sees which swimmers are owed a focus.
    const withNoFocus: CoachScheduleLessonItem = {
      ...privateItem,
      lesson: {
        ...privateItem.lesson,
        swimmers: [
          {
            swimmerId: SWIMMER_A_ID,
            firstName: "Morgan",
            lastName: "Lee",
            clubName: null,
            lastFocus: null,
          },
        ],
      },
    };
    renderRow(withNoFocus);
    expect(screen.getByText(/Last focus/i)).toBeInTheDocument();
    expect(screen.getByText("No focus set yet")).toBeInTheDocument();
  });

  it("renders 'No focus set yet' lines for swimmers without a priority on a family lesson", () => {
    // Family lesson: one swimmer has a priority, the other doesn't.
    // The one without still gets a labeled row with the placeholder so
    // the coach knows that swimmer is owed a focus.
    const familyMixed: CoachScheduleLessonItem = {
      ...familyItem,
      lesson: {
        ...familyItem.lesson,
        swimmers: [
          {
            ...familyItem.lesson.swimmers[0]!,
            lastFocus: {
              coachingPriority: "Kick wider",
              sessionDate: "2026-06-01",
            },
          },
          {
            ...familyItem.lesson.swimmers[1]!,
            lastFocus: null,
          },
        ],
      },
    };
    renderRow(familyMixed);
    expect(screen.getByText("Kick wider")).toBeInTheDocument();
    expect(screen.getByText("No focus set yet")).toBeInTheDocument();
  });
});
