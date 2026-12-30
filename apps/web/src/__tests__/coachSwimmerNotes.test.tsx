import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { CategoriesResponse, TimelineFocus, TimelineNote } from "@swim-app/shared";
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
  beforeLessonTitle,
  changedFocuses,
  splitTimeline,
} from "../content/CoachSwimmerDetailContent/notes/notebookEntries";
import NotesTab from "../content/CoachSwimmerDetailContent/tabs/NotesTab";

const SKILL_ID = "10000000-0000-4000-8000-000000000001";

const CATEGORIES: CategoriesResponse = [
  {
    id: "category-1",
    slug: "fundamentals",
    name: "Fundamentals",
    sortOrder: 1,
    skills: [
      {
        id: SKILL_ID,
        slug: "static-streamline",
        name: "Static streamline",
        type: "rubric",
        unit: null,
        stroke: null,
        ratedPerSide: false,
        notLegalAllowed: false,
        parentSkillId: null,
        sortOrder: 1,
        faultTags: [],
        descriptors: [],
      },
    ],
  },
];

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
  makeFocus(1, "2026-12-16", "Static streamline"),
  makeFocus(2, "2026-12-15", "Static streamline"),
  makeFocus(3, "2026-12-14", "Breath control"),
  makeNote(2, "2026-12-15T00:31:00.000Z", {
    body: "Calmer this week",
    lesson: { id: "40000000-0000-4000-8000-000000000001", startsAt: "2026-12-15T00:00:00.000Z" },
  }),
  makeNote(3, "2026-11-10T20:00:00.000Z", { body: "From November" }),
];

function renderTab(overrides: Partial<React.ComponentProps<typeof NotesTab>> = {}) {
  render(
    <NotesTab
      swimmer={{
        id: "swimmer-1",
        hasFamily: true,
        nextLesson: {
          id: "50000000-0000-4000-8000-000000000001",
          startsAt: "2026-12-31T18:00:00.000Z",
          status: "approved",
          poolName: null,
        },
      }}
      categories={CATEGORIES}
      timeline={TIMELINE}
      today="2026-12-29"
      {...overrides}
    />,
  );
}

const notebook = () => within(screen.getByRole("region", { name: "Notebook" }));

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

describe("NotesTab, the coach's view", () => {
  it("puts the focus next to the last private note", () => {
    renderTab();
    const panel = within(screen.getByRole("region", { name: "Before Thursday's lesson" }));
    expect(panel.getByText("Static streamline")).toBeInTheDocument();
    expect(panel.getByText("The family sees this on their Progress page")).toBeInTheDocument();
    expect(panel.getByText("Your last note, Dec 16")).toBeInTheDocument();
    expect(panel.getByText("Lets his head pop up")).toBeInTheDocument();
  });

  it("marks a focus only when it changed, and shows no note types", () => {
    renderTab();
    const markers = notebook().getAllByText(/^Focus set to/);
    expect(markers.map((marker) => marker.textContent)).toEqual([
      "Focus set to Static streamline.",
      "Focus set to Breath control.",
    ]);
    expect(screen.queryByText(/correction|observation/i)).toBeNull();
  });

  it("links notes to their skill and lesson", () => {
    renderTab();
    expect(notebook().getByRole("link", { name: "Static streamline" })).toHaveAttribute(
      "href",
      "/coach/swimmers/swimmer-1?tab=skills",
    );
    expect(notebook().getByRole("link", { name: "Lesson Dec 14" })).toBeInTheDocument();
  });

  it("opens older months one at a time", () => {
    renderTab();
    expect(screen.queryByText("From November")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show November" }));
    expect(screen.getByText("From November")).toBeInTheDocument();
  });

  it("searches every month, including skill names", () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Search the notebook" }));
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "november" } });
    expect(notebook().getByText("From November")).toBeInTheDocument();
    expect(notebook().queryByText("Calmer this week")).toBeNull();
    fireEvent.change(input, { target: { value: "streamline" } });
    expect(notebook().getByText("Lets his head pop up")).toBeInTheDocument();
  });

  it("saves a note with its skill", async () => {
    renderTab();
    fireEvent.change(screen.getByLabelText("New note"), { target: { value: "Good kick" } });
    fireEvent.change(screen.getByLabelText("Link a skill (optional)"), {
      target: { value: SKILL_ID },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save note" }));
    expect(await screen.findByText("Note saved.")).toBeInTheDocument();
    const formData = mockCreate.mock.calls[0]![4] as FormData;
    expect(Object.fromEntries(formData)).toEqual({
      body: "Good kick",
      skillId: SKILL_ID,
      noteType: "observation",
    });
    expect(screen.getByLabelText("New note")).toHaveValue("");
  });

  it("keeps an older note's type when editing it", async () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Actions for the 5:12 PM note" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    const input = screen.getByLabelText("Edit note");
    fireEvent.change(input, { target: { value: "Fixed" } });
    fireEvent.submit(input.closest("form")!);
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
    const formData = mockUpdate.mock.calls[0]![3] as FormData;
    expect(formData.get("noteType")).toBe("correction");
    expect(formData.get("skillId")).toBe(SKILL_ID);
  });

  it("asks before deleting a note", async () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Actions for the 5:12 PM note" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(mockDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(mockDelete).toHaveBeenCalled());
  });

  it("never passes a failed load off as an empty notebook", () => {
    renderTab({ timeline: null });
    expect(screen.getByText("Couldn't load notes.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Notebook" })).toBeNull();
    expect(screen.getByLabelText("New note")).toBeInTheDocument();
  });
});

describe("NotesTab, the family's view", () => {
  it("shows only the current focus", () => {
    renderTab();
    fireEvent.click(screen.getByRole("radio", { name: "The family" }));
    expect(screen.getByText("Coach Jason is working on")).toBeInTheDocument();
    expect(screen.getByText("Set Dec 16 after the Fundamentals evaluation")).toBeInTheDocument();
    expect(screen.getByText("Your notebook is hidden")).toBeInTheDocument();
    expect(screen.queryByText("Lets his head pop up")).toBeNull();
    expect(screen.queryByText("Breath control")).toBeNull();
    expect(screen.queryByLabelText("New note")).toBeNull();
  });
});

describe("NotesTab for a swimmer with no family", () => {
  it("doesn't claim a family can see the focus", () => {
    renderTab({ swimmer: { id: "swimmer-1", hasFamily: false, nextLesson: null } });
    fireEvent.click(screen.getByRole("radio", { name: "The family" }));
    expect(screen.getByText("What a family will see")).toBeInTheDocument();
    expect(
      screen.getByText(/^Once a family is linked, it shows on their Progress page, with/),
    ).toBeInTheDocument();
  });
});

describe("notebook helpers", () => {
  it("takes the current focus from the newest evaluation date, not the last one entered", () => {
    const entered = { ...makeFocus(4, "2026-12-01", "Old one"), createdAt: "2026-12-29T00:00:00.000Z" };
    expect(splitTimeline([entered, makeFocus(1, "2026-12-16", "Newest")]).focuses[0]!.body).toBe(
      "Newest",
    );
  });

  it("keeps a focus that comes back after another one", () => {
    const focuses = [
      makeFocus(3, "2026-12-16", "Kick"),
      makeFocus(2, "2026-12-15", "Pull"),
      makeFocus(1, "2026-12-14", "Kick"),
    ];
    expect(changedFocuses(focuses)).toHaveLength(3);
  });

  it("names the lesson so the day can't be mistaken", () => {
    const lessonOn = (startsAt: string) => ({
      id: "50000000-0000-4000-8000-000000000001",
      startsAt,
      status: "approved" as const,
      poolName: null,
    });
    expect(beforeLessonTitle(null, "2026-12-29")).toBe("Where things stand");
    // 6 PM in Los Angeles, already the 30th in UTC.
    expect(beforeLessonTitle(lessonOn("2026-12-30T02:00:00Z"), "2026-12-29")).toBe(
      "Before today's lesson",
    );
    expect(beforeLessonTitle(lessonOn("2027-01-05T18:00:00Z"), "2026-12-29")).toBe(
      "Before the lesson on Tue, Jan 5",
    );
  });
});
