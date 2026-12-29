import { vi, describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/components/ConfirmDialog", () => ({
  default: () => <div data-testid="confirm-dialog" />,
}));
vi.mock("@/components/LessonStatusBadge", () => ({
  default: () => null,
}));
vi.mock("../content/CoachLessonDetailContent/actions", () => ({
  cancelCoachLessonAction: vi.fn(),
  approveCoachLessonAction: vi.fn(),
  declineCoachLessonAction: vi.fn(),
  markNoShowAction: vi.fn(),
  undoNoShowAction: vi.fn(),
}));

import CoachLessonDetailContent from "../content/CoachLessonDetailContent/CoachLessonDetailContent";
import type {
  CoachLessonDetail,
  CoachLessonDetailSwimmer,
} from "@swim-app/shared";

const LESSON_ID = "aaaaaaaa-0000-0000-0000-000000000001";
const SWIMMER_ID = "bbbbbbbb-0000-0000-0000-000000000002";
const HOUSEHOLD_ID = "dddddddd-0000-0000-0000-000000000004";
const LOCATION_ID = "eeeeeeee-0000-0000-0000-000000000005";

const baseSwimmer: CoachLessonDetailSwimmer = {
  swimmerId: SWIMMER_ID,
  firstName: "Timmy",
  lastName: "Carbajal",
  age: 6,
  clubName: "Seal Beach Swim Club",
  lastLesson: {
    startsAt: "2026-12-23T22:00:00.000Z",
    poolName: "Swallows Park",
  },
  lastEval: {
    sessionDate: "2026-12-26",
    overallLevel: 3,
  },
  totalCount: 14,
  firstLessonAt: "2026-10-05",
  lastFocus: {
    coachingPriority: "Streamline off the wall, hold 3 seconds",
    sessionDate: "2026-12-26",
  },
};

const baseLesson: CoachLessonDetail = {
  id: LESSON_ID,
  householdId: HOUSEHOLD_ID,
  householdName: "Hector Carbajal",
  locationId: LOCATION_ID,
  locationName: "Carbajal Home Pool",
  locationAddress: "15333 Culver Dr Ste 800",
  locationCity: "Irvine",
  locationState: "CA",
  locationZip: "92604",
  isHomePool: true,
  startsAt: "2099-12-29T20:00:00.000Z",
  durationMinutes: 30,
  type: "private",
  status: "approved",
  swimmers: [baseSwimmer],
  expiresAt: null,
  approvedAt: "2099-12-28T10:00:00.000Z",
  declinedAt: null,
  declineReason: null,
  movedAt: null,
  previousStartsAt: null,
  createdAt: "2099-12-28T10:00:00.000Z",
  anonymizedAt: null,
  locationSnapshot: null,
  swimmerCount: null,
  chargeAmountCents: 6000,
  family: {
    householdId: HOUSEHOLD_ID,
    householdName: "Carbajal family",
    ownerFullName: "Hector Carbajal",
    ownerEmail: "hector@example.com",
    ownerPhone: "(949) 555-0142",
    balanceCents: 61000,
    approximatePrivateHours: 3.5,
  },
  booking: {
    bookedByName: "Hector Carbajal",
    bookedOnDate: "2099-12-28",
    chargedCents: 6000,
  },
};

describe("CoachLessonDetailContent — swimmer stats", () => {
  it("shows last lesson, last eval level, and lifetime counts", () => {
    render(<CoachLessonDetailContent lesson={baseLesson} />);
    expect(screen.getByText(/swallows park/i)).toBeInTheDocument();
    expect(screen.getByText(/level 3 overall/i)).toBeInTheDocument();
    expect(screen.getByText(/14 so far/i)).toBeInTheDocument();
    expect(screen.getByText(/since oct 2026/i)).toBeInTheDocument();
  });

  it("shows the Last focus coaching priority", () => {
    render(<CoachLessonDetailContent lesson={baseLesson} />);
    expect(
      screen.getByText(/streamline off the wall, hold 3 seconds/i),
    ).toBeInTheDocument();
  });

  it("falls back to First lesson when the swimmer has no prior lesson", () => {
    const first: CoachLessonDetail = {
      ...baseLesson,
      swimmers: [{ ...baseSwimmer, lastLesson: null, totalCount: 0, firstLessonAt: null }],
    };
    render(<CoachLessonDetailContent lesson={first} />);
    expect(screen.getByText(/first lesson/i)).toBeInTheDocument();
  });

  it("shows No evals yet when the swimmer has never been evaluated", () => {
    const noEval: CoachLessonDetail = {
      ...baseLesson,
      swimmers: [{ ...baseSwimmer, lastEval: null }],
    };
    render(<CoachLessonDetailContent lesson={noEval} />);
    expect(screen.getByText(/no evals yet/i)).toBeInTheDocument();
  });

  it("shows No focus set yet when the swimmer has no last focus", () => {
    const noFocus: CoachLessonDetail = {
      ...baseLesson,
      swimmers: [{ ...baseSwimmer, lastFocus: null }],
    };
    render(<CoachLessonDetailContent lesson={noFocus} />);
    expect(screen.getByText(/no focus set yet/i)).toBeInTheDocument();
  });
});

describe("CoachLessonDetailContent — Change this lesson card visibility", () => {
  it("renders the Change this lesson card on an approved lesson", () => {
    render(<CoachLessonDetailContent lesson={baseLesson} />);
    expect(
      screen.getByRole("heading", { name: /change this lesson/i }),
    ).toBeInTheDocument();
  });

  it("hides the Change this lesson card on a canceled lesson", () => {
    const canceled: CoachLessonDetail = { ...baseLesson, status: "canceled" };
    render(<CoachLessonDetailContent lesson={canceled} />);
    expect(
      screen.queryByRole("heading", { name: /change this lesson/i }),
    ).toBeNull();
  });

  it("hides the Change this lesson card on a declined lesson", () => {
    const declined: CoachLessonDetail = { ...baseLesson, status: "declined" };
    render(<CoachLessonDetailContent lesson={declined} />);
    expect(
      screen.queryByRole("heading", { name: /change this lesson/i }),
    ).toBeNull();
  });
});

describe("CoachLessonDetailContent — free lesson copy", () => {
  it("drops the refund sentence from the Change helper line and shows Free lesson in Booking", () => {
    const free: CoachLessonDetail = {
      ...baseLesson,
      chargeAmountCents: null,
      booking: { ...baseLesson.booking!, chargedCents: null },
    };
    render(<CoachLessonDetailContent lesson={free} />);
    expect(screen.getByText(/the family gets an email either way\./i)).toBeInTheDocument();
    expect(screen.queryByText(/canceling refunds/i)).toBeNull();
    expect(screen.getByText(/free lesson/i)).toBeInTheDocument();
  });

  it("shows the refund sentence and the charged amount when the lesson has a positive charge", () => {
    render(<CoachLessonDetailContent lesson={baseLesson} />);
    expect(
      screen.getByText(/canceling refunds \$60\.00 to the family's balance/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/\$60\.00 from balance/i)).toBeInTheDocument();
  });
});

describe("CoachLessonDetailContent — Booking card", () => {
  it("falls back to Unknown when bookedByName is null (scrubbed profile)", () => {
    const scrubbed: CoachLessonDetail = {
      ...baseLesson,
      booking: { ...baseLesson.booking!, bookedByName: null },
    };
    render(<CoachLessonDetailContent lesson={scrubbed} />);
    expect(screen.getByText("Unknown")).toBeInTheDocument();
  });
});

describe("CoachLessonDetailContent — Where card", () => {
  it("renders HOME POOL tag plus the address when live", () => {
    render(<CoachLessonDetailContent lesson={baseLesson} />);
    // Case-sensitive match on the ALL-CAPS tag so it doesn't collide
    // with the "Carbajal Home Pool" location name text.
    expect(screen.getByText("Home pool")).toBeInTheDocument();
    expect(
      screen.getByText(/15333 Culver Dr Ste 800, Irvine, CA 92604/),
    ).toBeInTheDocument();
  });

  it("drops the street line when the home-pool stub has an empty address", () => {
    const stub: CoachLessonDetail = {
      ...baseLesson,
      locationAddress: "",
      locationCity: "",
      locationState: "",
      locationZip: "",
    };
    render(<CoachLessonDetailContent lesson={stub} />);
    expect(screen.queryByText(/15333 Culver/)).toBeNull();
  });
});
