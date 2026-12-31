import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { EvaluationDraft, EvaluationToFinish, SkillInsightEvaluation } from "@swim-app/shared";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { mockSkip, mockUndoSkip, mockDiscard } = vi.hoisted(() => ({
  mockSkip: vi.fn(),
  mockUndoSkip: vi.fn(),
  mockDiscard: vi.fn(),
}));
vi.mock("@/lib/actions/skipEval", () => ({
  skipEvalAction: mockSkip,
  undoSkipEvalAction: mockUndoSkip,
}));
vi.mock("../content/CoachSwimmerDetailContent/actions", () => ({
  discardDraftAction: mockDiscard,
}));

import {
  draftProgress,
  groupByMonth,
  summarizeEvaluations,
  visibleMonths,
} from "../content/CoachSwimmerDetailContent/evaluations/evaluationViews";
import EvaluationsTab from "../content/CoachSwimmerDetailContent/tabs/EvaluationsTab";
import { makeGroup, makeInsights, makeSession, makeSkill, sessionIdFor } from "./fixtures/skillInsights";

const LESSON: EvaluationToFinish = {
  lessonId: "20000000-0000-4000-8000-000000000001",
  swimmerId: "swimmer-1",
  swimmerFirstName: "Timmy",
  swimmerLastName: "Test",
  startsAt: "2026-12-29T00:00:00Z",
  durationMinutes: 30,
  poolName: "Home Pool",
};

const CORE_ID = "10000000-0000-4000-8000-000000000101";
const BREATH_ID = "10000000-0000-4000-8000-000000000102";

const DRAFT: EvaluationDraft = {
  id: "30000000-0000-4000-8000-000000000001",
  swimmerId: "swimmer-1",
  screenSlug: "fundamentals",
  sessionDate: "2026-12-18",
  context: "practice",
  coachingPriority: null,
  breathingPattern: null,
  payload: { [CORE_ID]: draftEntry(3), [BREATH_ID]: draftEntry(null) },
  lessonId: null,
  createdAt: "2026-12-18T20:00:00Z",
  updatedAt: "2026-12-18T20:00:00Z",
};

function draftEntry(grade: 3 | null): EvaluationDraft["payload"][string] {
  return {
    grade,
    notLegal: false,
    noConcept: false,
    faultTags: [],
    capacityValue: "",
    capacityUnit: null,
    measurementValue: "",
    measurementUnit: null,
    golfScoreCategory: null,
    timeSeconds: "",
    strokeCountValue: "",
    note: "",
  };
}

function makeEvaluation(
  day: number,
  overrides: Partial<SkillInsightEvaluation> = {},
): SkillInsightEvaluation {
  return {
    sessionId: sessionIdFor(day),
    sessionDate: `2026-12-${String(day).padStart(2, "0")}`,
    context: "practice",
    groupSlug: "fundamentals",
    groupName: "Fundamentals",
    coachingPriority: null,
    ...overrides,
  };
}

const EVALUATIONS = [
  makeEvaluation(14, { groupSlug: "water-confidence", groupName: "Water confidence", context: "drill" }),
  makeEvaluation(15),
  makeEvaluation(16, { coachingPriority: "Static streamline" }),
];

const SKILLS = [
  makeSkill(
    "core-stability",
    "Core stability",
    [
      makeSession(15, 2),
      makeSession(16, 4, {
        change: "up",
        previousGrade: 2,
        previousSessionDate: "2026-12-15",
        correction: { correctedOn: "2026-12-17", previousGrade: 3 },
      }),
    ],
    { skillId: CORE_ID },
  ),
  makeSkill(
    "breath-control",
    "Breath control",
    [
      makeSession(15, 3),
      makeSession(16, 2, {
        change: "slipped",
        previousGrade: 3,
        previousSessionDate: "2026-12-15",
        faultTags: ["Holds breath"],
      }),
    ],
    { skillId: BREATH_ID },
  ),
  makeSkill("front-float", "Front float", [makeSession(14, 3)], {
    groupSlugs: ["water-confidence"],
  }),
];

const INSIGHTS = makeInsights({
  evaluations: EVALUATIONS,
  skills: SKILLS,
  groups: [
    makeGroup("fundamentals", "Fundamentals"),
    makeGroup("water-confidence", "Water confidence"),
    makeGroup("freestyle", "Freestyle"),
  ],
});

function renderTab(overrides: Partial<React.ComponentProps<typeof EvaluationsTab>> = {}) {
  render(
    <EvaluationsTab
      swimmerId="swimmer-1"
      insights={INSIGHTS}
      lessons={[]}
      drafts={[]}
      today="2026-12-29"
      {...overrides}
    />,
  );
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.open = false;
  };
});

beforeEach(() => {
  mockSkip.mockReset().mockResolvedValue({ kind: "ok" });
  mockUndoSkip.mockReset().mockResolvedValue({ kind: "ok" });
  mockDiscard.mockReset().mockResolvedValue({ ok: true });
});

describe("EvaluationsTab", () => {
  it("starts with the To finish card", () => {
    renderTab({ drafts: [DRAFT] });
    expect(screen.getAllByRole("heading")[0]).toHaveTextContent("To finish");
    expect(screen.queryByText(/evaluations? so far|groups covered|since last/i)).toBeNull();
  });

  it("describes each evaluation and opens what changed", () => {
    renderTab();
    const latest = screen.getByText("Latest").closest("li")!;
    expect(latest).toHaveTextContent("Practice · 2 ratings · 1 up · 1 slipped · 1 corrected");
    expect(latest).toHaveTextContent("Priority: Static streamline");
    expect(screen.getByText(/First Fundamentals evaluation/)).toBeInTheDocument();
    expect(screen.getByText(/First evaluation/)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "What changed in the Dec 16 Fundamentals evaluation" }),
    );
    expect(within(latest).getByText("What changed since Dec 15")).toBeInTheDocument();
    expect(within(latest).getByText("Up 2")).toBeInTheDocument();
    expect(within(latest).getByText("Corrected Dec 17, was Competent")).toBeInTheDocument();
    expect(within(latest).getByText("Holds breath")).toBeInTheDocument();
  });

  it("filters by context and skill group", () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Drill" }));
    expect(screen.getAllByRole("link", { name: /^Edit the/ })).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Skill group"), { target: { value: "fundamentals" } });
    expect(screen.getByText("No evaluations match these filters.")).toBeInTheDocument();
  });

  it("merges lessons and drafts, showing a started lesson once", () => {
    renderTab({ lessons: [LESSON], drafts: [DRAFT] });
    expect(screen.getByText("2 items · lessons from the last 14 days")).toBeInTheDocument();
    expect(screen.getByText("4:00 PM · 30 min · Home Pool")).toBeInTheDocument();
    expect(
      screen.getByText("Started Fri, Dec 18 · Practice · 1 of 2 skills rated"),
    ).toBeInTheDocument();
  });

  it("hides a lesson whose evaluation is already a draft", () => {
    renderTab({ lessons: [LESSON], drafts: [{ ...DRAFT, lessonId: LESSON.lessonId }] });
    expect(screen.queryByRole("link", { name: "Evaluate" })).toBeNull();
    expect(screen.getByRole("link", { name: "Continue" })).toBeInTheDocument();
  });

  it("skips a lesson and can undo it", async () => {
    renderTab({ lessons: [LESSON] });
    fireEvent.click(screen.getByRole("button", { name: /Skip the/ }));
    // Undo can show a moment before the skip has fully settled and enabled it.
    const undo = await screen.findByRole("button", { name: "Undo" });
    await waitFor(() => expect(undo).toBeEnabled());
    fireEvent.click(undo);
    expect(await screen.findByRole("link", { name: "Evaluate" })).toBeInTheDocument();
    expect(mockUndoSkip).toHaveBeenCalledWith(LESSON.lessonId, "swimmer-1");
  });

  it("asks before discarding a draft", async () => {
    renderTab({ drafts: [DRAFT] });
    fireEvent.click(screen.getByRole("button", { name: "Discard the Fundamentals draft" }));
    expect(mockDiscard).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.queryByText("To finish")).toBeNull());
    expect(mockDiscard).toHaveBeenCalledWith(DRAFT.id);
  });

  it("keeps the draft and says so when discarding fails", async () => {
    mockDiscard.mockResolvedValue({ ok: false, status: 500 });
    renderTab({ drafts: [DRAFT] });
    fireEvent.click(screen.getByRole("button", { name: "Discard the Fundamentals draft" }));
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't discard the draft");
    expect(screen.getByRole("link", { name: "Continue" })).toBeInTheDocument();
  });

  it("still reports a failed skip after the discard dialog was opened", async () => {
    mockSkip.mockResolvedValue({ kind: "error", message: "Couldn't skip that lesson." });
    renderTab({ drafts: [DRAFT], lessons: [LESSON] });
    fireEvent.click(screen.getByRole("button", { name: "Discard the Fundamentals draft" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    fireEvent.click(screen.getByRole("button", { name: /Skip the/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't skip that lesson.");
  });

  it("never passes a failed load off as nothing to finish", () => {
    renderTab({ lessons: null });
    expect(screen.getByText("Couldn't load everything left to finish.")).toBeInTheDocument();
  });
});

describe("evaluation views", () => {
  it("shows whole months until there are enough", () => {
    const summaries = summarizeEvaluations(
      [
        makeEvaluation(1, { sessionDate: "2026-10-01" }),
        makeEvaluation(2, { sessionDate: "2026-11-02" }),
        makeEvaluation(3, { sessionDate: "2026-11-03" }),
        makeEvaluation(4),
      ],
      [],
    );
    const months = groupByMonth(summaries);
    expect(months.map((group) => group.month)).toEqual(["2026-12", "2026-11", "2026-10"]);
    expect(visibleMonths(months, 2)).toHaveLength(2);
  });

  it("counts a start in a draft only once every part is rated", () => {
    const partIds = ["10000000-0000-4000-8000-000000000201", "10000000-0000-4000-8000-000000000202"];
    const skills = [
      makeSkill("track-start", "Track start", [], { isComposite: true, groupSlugs: ["starts"] }),
      ...partIds.map((skillId, index) =>
        makeSkill(`part-${index}`, "Part", [], { skillId, parentSlug: "track-start", groupSlugs: [] }),
      ),
    ];
    const draft = { ...DRAFT, screenSlug: "starts" };
    const half = { ...draft, payload: { [partIds[0]!]: draftEntry(3) } };
    const full = { ...draft, payload: { [partIds[0]!]: draftEntry(3), [partIds[1]!]: draftEntry(3) } };
    expect(draftProgress(half, skills)).toMatchObject({ ratedCount: 0, totalCount: 1 });
    expect(draftProgress(full, skills).ratedCount).toBe(1);
  });
});
