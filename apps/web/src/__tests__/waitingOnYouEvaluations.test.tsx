// WaitingOnYouCard "Evaluations to finish" section:
// - Renders an Evaluate link that carries ?lessonId=<id>.
// - Skip removes the row and surfaces a toast with Undo.
// - Undo puts the row back.
// - Section hides when every input is empty (and no fetch failed).

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import type { EvaluationToFinish, LessonResponse, CoachPendingHomePool } from "@swim-app/shared";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/dashboard",
  useSearchParams: () => ({ get: () => null }),
}));

const { mockSkip, mockUndoSkip } = vi.hoisted(() => ({
  mockSkip: vi.fn(),
  mockUndoSkip: vi.fn(),
}));

vi.mock("@/content/CoachDashboardContent/skipEvalActions", () => ({
  skipEvalAction: mockSkip,
  undoSkipEvalAction: mockUndoSkip,
}));

vi.mock("@/components/CoachLessonRow/actions", () => ({
  approveLessonAction: vi.fn(),
  declineLessonAction: vi.fn(),
}));

vi.mock("@/content/CoachDashboardContent/poolRequestsActions", () => ({
  approvePoolRequestAction: vi.fn(),
  rejectPoolRequestAction: vi.fn(),
}));

import WaitingOnYouCard from "@/content/CoachDashboardContent/WaitingOnYouCard";

const LESSON_ID = "11111111-0000-4000-8000-000000000001";
const SWIMMER_ID = "22222222-0000-4000-8000-000000000002";

const evalItem: EvaluationToFinish = {
  lessonId: LESSON_ID,
  swimmerId: SWIMMER_ID,
  swimmerFirstName: "Mia",
  swimmerLastName: "Kowal",
  startsAt: "2026-12-23T22:30:00.000Z",
  durationMinutes: 30,
  poolName: "Aldo House Pool",
};

function renderCard(evaluations: EvaluationToFinish[]) {
  render(
    <WaitingOnYouCard
      initialBookings={[] as LessonResponse[]}
      initialPools={[] as CoachPendingHomePool[]}
      initialEvaluations={evaluations}
      householdNames={{}}
      bookingsResult={{ ok: true, data: [] }}
      poolsResult={{ ok: true, data: [] }}
      evaluationsResult={{ ok: true, data: evaluations }}
      nowIso="2026-12-28T00:00:00.000Z"
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockSkip.mockResolvedValue({ kind: "ok" });
  mockUndoSkip.mockResolvedValue({ kind: "ok" });
});

describe("WaitingOnYouCard — Evaluations to finish", () => {
  it("renders a row with the swimmer name, meta line, and a lesson-linked Evaluate button", () => {
    renderCard([evalItem]);
    expect(screen.getByText("Mia Kowal")).toBeInTheDocument();
    // Meta line format is handled by formatLessonMeta: "<weekday>, <mon> <day> · <time> · <pool>"
    expect(screen.getByText(/Aldo House Pool/)).toBeInTheDocument();
    const evaluateLink = screen.getByRole("link", { name: "Evaluate Mia" });
    expect(evaluateLink).toHaveAttribute(
      "href",
      `/coach/swimmers/${SWIMMER_ID}/evaluate?lessonId=${LESSON_ID}`,
    );
  });

  it("Skip removes the row and shows the Skipped toast with Undo", async () => {
    renderCard([evalItem]);
    const skipButton = screen.getByTestId(`eval-row-skip-${LESSON_ID}-${SWIMMER_ID}`);
    await act(async () => {
      fireEvent.click(skipButton);
    });

    // Row gone.
    expect(screen.queryByTestId(`eval-row-${LESSON_ID}-${SWIMMER_ID}`)).toBeNull();
    // Toast up.
    const toast = screen.getByTestId("eval-skip-toast");
    expect(toast).toHaveTextContent(/Skipped Mia/i);
    expect(screen.getByTestId("eval-skip-toast-undo")).toBeInTheDocument();
    // Server action fired with the right ids.
    expect(mockSkip).toHaveBeenCalledWith(LESSON_ID, SWIMMER_ID);
  });

  it("Undo restores the row and calls undoSkipEvalAction", async () => {
    renderCard([evalItem]);
    await act(async () => {
      fireEvent.click(screen.getByTestId(`eval-row-skip-${LESSON_ID}-${SWIMMER_ID}`));
    });
    expect(screen.queryByTestId(`eval-row-${LESSON_ID}-${SWIMMER_ID}`)).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByTestId("eval-skip-toast-undo"));
    });

    expect(screen.getByTestId(`eval-row-${LESSON_ID}-${SWIMMER_ID}`)).toBeInTheDocument();
    expect(mockUndoSkip).toHaveBeenCalledWith(LESSON_ID, SWIMMER_ID);
  });

  it("hides the whole card when bookings, pools and evaluations are all empty and no fetch failed", () => {
    renderCard([]);
    expect(screen.queryByTestId("waiting-on-you")).toBeNull();
  });

  it("rolls evaluations into the total pill at the top of the card", () => {
    renderCard([evalItem]);
    // Count pill shows the overall total: 0 bookings + 0 pools + 1 eval = 1.
    const card = screen.getByTestId("waiting-on-you");
    expect(card).toHaveTextContent("Waiting on you");
    // The first pill after the heading is the total count.
    const pills = card.querySelectorAll("span.rounded-full");
    expect(pills[0]?.textContent).toBe("1");
  });
});
