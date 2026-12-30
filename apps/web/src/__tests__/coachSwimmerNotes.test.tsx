import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  labelSkills,
  type CategoriesResponse,
  type TimelineFocus,
  type TimelineNote,
} from "@swim-app/shared";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { mockRefresh, mockCreate, mockUpdate, mockDelete } = vi.hoisted(() => ({
  mockRefresh: vi.fn(),
  mockCreate: vi.fn(),
  mockUpdate: vi.fn(),
  mockDelete: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
vi.mock("@/lib/actions/notes", () => ({
  createNoteAction: mockCreate,
  updateNoteAction: mockUpdate,
  deleteNoteAction: mockDelete,
}));

import {
  buildEntries,
  groupByDay,
  prioritySkillId,
  visibleDays,
} from "../content/CoachSwimmerDetailContent/notes/noteViews";
import NotesTab from "../content/CoachSwimmerDetailContent/tabs/NotesTab";

const SKILL_ID = "10000000-0000-4000-8000-000000000001";

const CATCH_FLY_ID = "10000000-0000-4000-8000-000000000003";

type CategorySkill = CategoriesResponse[number]["skills"][number];

function makeSkill(id: string, name: string, overrides: Partial<CategorySkill> = {}): CategorySkill {
  return {
    id,
    slug: id,
    name,
    type: "rubric",
    unit: null,
    stroke: null,
    ratedPerSide: false,
    notLegalAllowed: false,
    parentSkillId: null,
    sortOrder: 1,
    faultTags: [],
    descriptors: [],
    ...overrides,
  };
}

const CATEGORIES: CategoriesResponse = [
  {
    id: "category-1",
    slug: "fundamentals",
    name: "Fundamentals",
    sortOrder: 1,
    skills: [
      makeSkill(SKILL_ID, "Static streamline"),
      makeSkill("10000000-0000-4000-8000-000000000004", "Streamline"),
      makeSkill("10000000-0000-4000-8000-000000000002", "Catch", { stroke: "free" }),
      makeSkill(CATCH_FLY_ID, "Catch", { stroke: "fly" }),
      makeSkill("10000000-0000-4000-8000-000000000005", "Distance", { parentSkillId: SKILL_ID }),
    ],
  },
];
const LABELS = labelSkills(CATEGORIES.flatMap((category) => category.skills));

function makeNote(id: number, createdAt: string, overrides: Partial<TimelineNote> = {}): TimelineNote {
  return {
    type: "note",
    id: `20000000-0000-4000-8000-00000000000${id}`,
    body: `Note ${id}`,
    noteType: "observation",
    createdAt,
    skillId: null,
    lesson: null,
    evaluation: null,
    ...overrides,
  };
}

function makeFocus(id: number, sessionDate: string, body: string): TimelineFocus {
  return {
    type: "focus",
    id: `30000000-0000-4000-8000-00000000000${id}`,
    body,
    sessionDate,
    createdAt: `${sessionDate}T18:00:00.000Z`,
    groupName: "Fundamentals",
    coachFirstName: "Jason",
  };
}

const LINKED_NOTE = makeNote(1, "2026-12-17T01:12:00.000Z", {
  body: "Lets his head pop up",
  noteType: "correction",
  skillId: SKILL_ID,
});

const TIMELINE = [
  LINKED_NOTE,
  makeFocus(1, "2026-12-16", "Working on Static streamline: squeeze the ears"),
  makeFocus(2, "2026-12-15", "Breathe out slowly"),
  makeNote(2, "2026-12-15T00:31:00.000Z", { body: "Calmer this week" }),
  makeNote(3, "2026-12-15T00:35:00.000Z", { body: "Five slow bubbles", noteType: "drill" }),
];

function tab(overrides: Partial<React.ComponentProps<typeof NotesTab>> = {}) {
  return (
    <NotesTab
      swimmer={{ id: "swimmer-1", hasFamily: true }}
      categories={CATEGORIES}
      timeline={TIMELINE}
      {...overrides}
    />
  );
}

function renderTab(overrides: Partial<React.ComponentProps<typeof NotesTab>> = {}) {
  return render(tab(overrides));
}

function switchLabels() {
  return screen.getAllByRole("radio").map((radio) => radio.closest("label")!.textContent);
}

function pickType(value: string) {
  fireEvent.change(screen.getByRole("combobox", { name: "Filter by type" }), { target: { value } });
}

function dayHeadings() {
  return screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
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
  mockRefresh.mockReset();
  for (const mock of [mockCreate, mockUpdate, mockDelete]) {
    mock.mockReset().mockResolvedValue({ status: "success" });
  }
});

describe("NotesTab", () => {
  it("lists notes and priorities by day, newest first", () => {
    renderTab();
    expect(dayHeadings()).toEqual(["Wednesday, Dec 16", "Tuesday, Dec 15", "Monday, Dec 14"]);
    const priority = screen.getByText(/^Working on Static streamline/).closest("li")!;
    expect(priority).toHaveTextContent("Family sees this");
    expect(priority).toHaveTextContent("Coaching priority from the evaluation");
    const note = screen.getByText("Lets his head pop up").closest("li")!;
    expect(note).toHaveTextContent("Correction");
    expect(note).not.toHaveTextContent("Family sees this");
    // The day's priority comes before its notes.
    expect(priority.compareDocumentPosition(note)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("switches between private notes and what the family sees, with counts", () => {
    renderTab();
    expect(switchLabels()).toEqual(["All 5", "Only you 3", "Family sees 1"]);

    fireEvent.click(screen.getByRole("radio", { name: /^Only you/ }));
    expect(screen.queryByText("Family sees this")).toBeNull();
    expect(screen.getByText("Lets his head pop up")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /^Family sees/ }));
    expect(screen.getAllByText("Family sees this")).toHaveLength(1);
    expect(screen.queryByText("Earlier priority")).toBeNull();
    expect(screen.queryByText("Lets his head pop up")).toBeNull();
    expect(switchLabels()).toEqual(["All 5", "Only you 3", "Family sees 1"]);
  });

  it("marks only the newest priority as seen by the family", () => {
    renderTab();
    const earlier = screen.getByText("Breathe out slowly").closest("li")!;
    expect(earlier).toHaveTextContent("Earlier priority");
    expect(earlier).not.toHaveTextContent("Family sees this");
    expect(screen.getAllByText("Family sees this")).toHaveLength(1);

    fireEvent.click(screen.getByRole("radio", { name: /^Only you/ }));
    expect(screen.queryByText("Breathe out slowly")).toBeNull();
  });

  it("filters by type, which hides priorities and updates the counts", () => {
    renderTab();
    const options = within(screen.getByRole("combobox", { name: "Filter by type" }));
    expect(options.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "All types",
      "Observation",
      "Correction",
      "Drill",
      "Recommendation",
    ]);
    pickType("drill");
    expect(screen.getByText("Five slow bubbles")).toBeInTheDocument();
    expect(screen.queryByText("Lets his head pop up")).toBeNull();
    expect(screen.queryByText("Family sees this")).toBeNull();
    expect(switchLabels()).toEqual(["All 1", "Only you 1", "Family sees 0"]);

    fireEvent.click(screen.getByRole("radio", { name: /^Family sees/ }));
    expect(screen.getByText("Coaching priorities don't have a type.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(switchLabels()).toEqual(["All 5", "Only you 3", "Family sees 1"]);
  });

  it("filters to a skill from its tag, priorities included", () => {
    renderTab();
    fireEvent.click(screen.getAllByRole("button", { name: "Show only Static streamline" })[0]!);
    expect(switchLabels()).toEqual(["All 2", "Only you 1", "Family sees 1"]);
    expect(screen.queryByText("Calmer this week")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop showing only Static streamline" }));
    expect(screen.getByText("Calmer this week")).toBeInTheDocument();
  });

  it("shows older notes when asked", () => {
    const days = Array.from({ length: 10 }, (_, index) =>
      makeNote(index, `2026-12-${20 - index}T20:00:00.000Z`),
    );
    renderTab({ timeline: days });
    expect(dayHeadings()).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Show older notes" }));
    expect(dayHeadings()).toHaveLength(10);
    expect(screen.queryByRole("button", { name: "Show older notes" })).toBeNull();
  });

  it("saves a note with its type and skill, starting from Observation", async () => {
    renderTab();
    const type = screen.getByRole("combobox", { name: "Note type" });
    expect(type).toHaveValue("observation");
    fireEvent.change(screen.getByLabelText("New note"), { target: { value: "Good kick" } });
    fireEvent.change(type, { target: { value: "recommendation" } });
    fireEvent.change(screen.getByLabelText("Link a skill (optional)"), {
      target: { value: SKILL_ID },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    expect(await screen.findByText("Note saved.")).toBeInTheDocument();
    const formData = mockCreate.mock.calls[0]![4] as FormData;
    expect(Object.fromEntries(formData)).toEqual({
      body: "Good kick",
      skillId: SKILL_ID,
      noteType: "recommendation",
    });
    expect(screen.getByLabelText("New note")).toHaveValue("");
    expect(type).toHaveValue("observation");
  });

  it("slides in only the note that was just saved, and never on a filter change", async () => {
    const { rerender } = renderTab();
    fireEvent.click(screen.getByRole("radio", { name: /^Family sees/ }));
    fireEvent.change(screen.getByLabelText("New note"), { target: { value: "Good kick" } });
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    await screen.findByText("Note saved.");
    rerender(tab({ timeline: [makeNote(9, "2026-12-17T20:00:00.000Z", { body: "Good kick" }), ...TIMELINE] }));
    // The switch goes back to All, or the new note would be hidden.
    const saved = () => screen.getByText("Good kick").closest("li")!;
    expect(saved().className).toContain("saved");
    expect(screen.getByText("Calmer this week").closest("li")!.className).not.toContain("saved");
    fireEvent.click(screen.getByRole("radio", { name: /^Only you/ }));
    expect(saved().className).not.toContain("saved");
  });

  it("edits a note, type included", async () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Actions for the Dec 16, 5:12 PM note" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Edit",
      "Delete",
    ]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    const form = screen.getByLabelText("Edit note").closest("form")!;
    const type = within(form).getByRole("combobox", { name: "Note type" });
    expect(type).toHaveValue("correction");
    fireEvent.change(type, { target: { value: "drill" } });
    fireEvent.submit(form);
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
    const formData = mockUpdate.mock.calls[0]![3] as FormData;
    expect(formData.get("noteType")).toBe("drill");
    expect(formData.get("skillId")).toBe(SKILL_ID);
  });

  it("asks before deleting a note", async () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Actions for the Dec 16, 5:12 PM note" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(mockDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(mockDelete).toHaveBeenCalled());
  });

  it("only lets a priority open its evaluation", () => {
    renderTab();
    fireEvent.click(
      screen.getByRole("button", { name: "Actions for the Dec 16 Fundamentals priority" }),
    );
    const items = screen.getAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual(["Open evaluation"]);
    expect(items[0]).toHaveAttribute(
      "href",
      expect.stringContaining("editSession=30000000-0000-4000-8000-000000000001"),
    );
  });

  it("doesn't claim a family sees a priority before one is linked", () => {
    renderTab({ swimmer: { id: "swimmer-1", hasFamily: false } });
    expect(screen.queryByText("Family sees this")).toBeNull();
    expect(screen.getAllByText("A linked family will see this")).toHaveLength(1);
  });

  it("never passes a failed load off as no notes", () => {
    renderTab({ timeline: null });
    expect(screen.getByText("Couldn't load notes.")).toBeInTheDocument();
    expect(screen.queryByText(/^Nothing here yet/)).toBeNull();
    expect(screen.getByLabelText("New note")).toBeInTheDocument();
  });
});

describe("note views", () => {
  const skillFor = (body: string, groupName = "Fundamentals") =>
    prioritySkillId({ body, groupName }, CATEGORIES, LABELS);

  it("finds the skill a priority names", () => {
    expect(skillFor("working on static streamline.")).toBe(SKILL_ID);
    expect(skillFor("Scared of water in face")).toBeNull();
    expect(skillFor("Catching up on breathing")).toBeNull();
    expect(skillFor("Distance off the wall")).toBeNull();
  });

  it("uses the evaluation's group for a name shared by strokes", () => {
    expect(skillFor("Catch", "Butterfly")).toBe(CATCH_FLY_ID);
    expect(skillFor("Catch")).toBeNull();
  });

  it("picks the newest priority by evaluation date, then by when it was saved", () => {
    const enteredLate = {
      ...makeFocus(1, "2026-12-01", "Old, entered late"),
      createdAt: "2026-12-29T18:00:00.000Z",
    };
    const morning = makeFocus(2, "2026-12-16", "Morning");
    const evening = { ...makeFocus(3, "2026-12-16", "Evening"), createdAt: "2026-12-17T02:00:00.000Z" };
    const entries = buildEntries([enteredLate, morning, evening], CATEGORIES, LABELS);
    const visible = entries.filter((entry) => entry.isFamilyVisible);
    expect(visible.map((entry) => entry.item.body)).toEqual(["Evening"]);
  });

  it("never cuts a day in half", () => {
    const days = groupByDay(buildEntries(TIMELINE, CATEGORIES, LABELS));
    expect(days.map((day) => day.entries.length)).toEqual([2, 1, 2]);
    expect(visibleDays(days, 1)).toHaveLength(1);
    expect(visibleDays(days, 3)).toHaveLength(2);
  });
});
