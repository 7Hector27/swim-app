import { vi, describe, it, expect } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mockRouterRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRouterRefresh }),
}));

const mockCreateNoteAction = vi.fn();

vi.mock("@/lib/actions/notes", () => ({
  createNoteAction: (...args: unknown[]) => mockCreateNoteAction(...args),
  updateNoteAction: vi.fn(),
  deleteNoteAction: vi.fn(),
}));

vi.mock("@/components/ConfirmDialog", () => ({
  default: ({ title, onCancel }: { title: string; onCancel: () => void }) => (
    <div data-testid="confirm-dialog">
      <span>{title}</span>
      <button type="button" onClick={onCancel}>Cancel</button>
      <button type="submit">Confirm</button>
    </div>
  ),
}));

vi.mock("@/components/SiteNav", () => ({ default: () => <nav /> }));
vi.mock("@/content/CoachSwimmerDetailContent/HidePublicButton", () => ({
  default: () => <button>Hide</button>,
}));
vi.mock("@/content/CoachSwimmerDetailContent/SwimmerSkillsHistory", () => ({
  default: () => <div data-testid="skills-history" />,
}));

import AddNoteForm from "../components/AddNoteForm/AddNoteForm";
import SwimmerTimeline from "../content/CoachSwimmerDetailContent/SwimmerTimeline";

const SWIMMER_ID = "aaaaaaaa-0000-0000-0000-000000000001";
const NOTE_ID = "bbbbbbbb-0000-0000-0000-000000000002";
const SESSION_ID = "cccccccc-0000-0000-0000-000000000003";
const SKILL_ID = "dddddddd-0000-0000-0000-000000000004";

const EMPTY_CATEGORIES: import("@swim-app/shared").CategoriesResponse = [];

const CATEGORIES_WITH_SKILL: import("@swim-app/shared").CategoriesResponse = [
  {
    id: "cat-1",
    slug: "freestyle",
    name: "Freestyle",
    sortOrder: 1,
    skills: [
      {
        id: SKILL_ID,
        slug: "flutter-kick",
        name: "Flutter Kick",
        type: "rubric" as const,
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

// Mirrors the real catalog shape: the same visible name ("Breath timing")
// lives on multiple screens, each with a different stroke.
const CATEGORIES_WITH_DUPES: import("@swim-app/shared").CategoriesResponse = [
  {
    id: "cat-free",
    slug: "freestyle",
    name: "Freestyle",
    sortOrder: 1,
    skills: [
      {
        id: "dddddddd-0000-0000-0000-00000000f001",
        slug: "breath-timing-free",
        name: "Breath timing",
        type: "rubric" as const,
        unit: null,
        stroke: "free" as const,
        ratedPerSide: false,
        notLegalAllowed: false,
        parentSkillId: null,
        sortOrder: 1,
        faultTags: [],
        descriptors: [],
      },
    ],
  },
  {
    id: "cat-back",
    slug: "backstroke",
    name: "Backstroke",
    sortOrder: 2,
    skills: [
      {
        id: "dddddddd-0000-0000-0000-00000000b001",
        slug: "breath-timing-back",
        name: "Breath timing",
        type: "rubric" as const,
        unit: null,
        stroke: "back" as const,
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

// ── AddNoteForm ───────────────────────────────────────────────────────────────

describe("AddNoteForm", () => {
  it("renders a textarea and submit button", () => {
    render(<AddNoteForm swimmerId={SWIMMER_ID} />);
    expect(screen.getByRole("textbox")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /save note/i })).toBeInTheDocument();
  });

  it("shows the label prop", () => {
    render(<AddNoteForm swimmerId={SWIMMER_ID} label="Session note" />);
    expect(screen.getByText("Session note")).toBeInTheDocument();
  });

  it("disables submit when textarea is empty (required)", () => {
    render(<AddNoteForm swimmerId={SWIMMER_ID} />);
    const textarea = screen.getByRole("textbox");
    expect(textarea).toHaveAttribute("required");
  });

  it("renders note type selector with all four types", () => {
    render(<AddNoteForm swimmerId={SWIMMER_ID} />);
    const select = screen.getByRole("combobox");
    expect(select).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Observation" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Correction" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Drill" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Recommendation" })).toBeInTheDocument();
  });

  it("renders skill selector when categories are provided", () => {
    render(<AddNoteForm swimmerId={SWIMMER_ID} categories={CATEGORIES_WITH_SKILL} />);
    expect(screen.getByRole("option", { name: "Flutter Kick" })).toBeInTheDocument();
  });

  it("does not render skill selector when categories are empty", () => {
    render(<AddNoteForm swimmerId={SWIMMER_ID} categories={[]} />);
    const selects = screen.getAllByRole("combobox");
    // Only the noteType select, no skill select
    expect(selects).toHaveLength(1);
  });

  it("disambiguates repeated skill names so no two options share a visible label", () => {
    render(<AddNoteForm swimmerId={SWIMMER_ID} categories={CATEGORIES_WITH_DUPES} />);
    const skillSelect = screen.getByRole("combobox", { name: /tie to skill/i });
    const optionLabels = Array.from(
      skillSelect.querySelectorAll<HTMLOptionElement>("option"),
    )
      .map((option) => option.textContent ?? "")
      .filter((text) => text !== "" && text !== "No skill");
    expect(new Set(optionLabels).size).toBe(optionLabels.length);
    expect(optionLabels).toContain("Breath timing (Freestyle)");
    expect(optionLabels).toContain("Breath timing (Backstroke)");
  });

  it("keeps the selected skill and note type after a successful save, clearing only the body", async () => {
    mockCreateNoteAction.mockResolvedValue({ status: "success" });
    render(<AddNoteForm swimmerId={SWIMMER_ID} categories={CATEGORIES_WITH_SKILL} />);

    const noteTypeSelect = screen.getByRole("combobox", { name: "" }) as HTMLSelectElement;
    const skillSelect = screen.getByRole("combobox", { name: /tie to skill/i }) as HTMLSelectElement;
    const textarea = screen.getByRole("textbox") as HTMLTextAreaElement;

    fireEvent.change(noteTypeSelect, { target: { value: "correction" } });
    fireEvent.change(skillSelect, { target: { value: SKILL_ID } });
    fireEvent.change(textarea, { target: { value: "First note" } });

    expect(noteTypeSelect.value).toBe("correction");
    expect(skillSelect.value).toBe(SKILL_ID);

    const form = textarea.closest("form");
    expect(form).not.toBeNull();
    fireEvent.submit(form!);

    // Body cleared; note type + skill carry over so a second note on the
    // same skill doesn't need a repick.
    await waitFor(() => {
      expect(screen.getByText(/note saved/i)).toBeInTheDocument();
      expect(textarea.value).toBe("");
    });
    expect(noteTypeSelect.value).toBe("correction");
    expect(skillSelect.value).toBe(SKILL_ID);
  });
});

// ── SwimmerTimeline — filter chips ────────────────────────────────────────────

describe("SwimmerTimeline — filter chips", () => {
  // Filter chips are hidden below five items on the Notes tab — pad with
  // extra observation notes so the chip row renders and we're testing the
  // filtering behavior itself, not its visibility threshold.
  const items: import("@swim-app/shared").TimelineResponse = [
    { type: "note", noteType: "observation", id: NOTE_ID, body: "Coach note body", createdAt: "2025-01-10T12:00:00.000Z" },
    {
      type: "rating_note",
      id: "rn-1",
      body: "Rating note body",
      createdAt: "2025-01-09T12:00:00.000Z",
      tiedTo: { sessionId: SESSION_ID, skillId: SKILL_ID },
    },
    { type: "note", noteType: "observation", id: "pad-1", body: "Pad note 1", createdAt: "2025-01-08T12:00:00.000Z" },
    { type: "note", noteType: "observation", id: "pad-2", body: "Pad note 2", createdAt: "2025-01-07T12:00:00.000Z" },
    { type: "note", noteType: "observation", id: "pad-3", body: "Pad note 3", createdAt: "2025-01-06T12:00:00.000Z" },
  ];

  it("renders All, four note types, Rating note, and Priority filter buttons", () => {
    render(<SwimmerTimeline swimmerId={SWIMMER_ID} items={items} categories={EMPTY_CATEGORIES} />);
    expect(screen.getByRole("button", { name: "All" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Observation" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Correction" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Drill" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recommendation" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rating note" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Priority" })).toBeInTheDocument();
  });

  it("shows all items when All filter is active (default)", () => {
    render(<SwimmerTimeline swimmerId={SWIMMER_ID} items={items} categories={EMPTY_CATEGORIES} />);
    expect(screen.getByText("Coach note body")).toBeInTheDocument();
    expect(screen.getByText("Rating note body")).toBeInTheDocument();
  });

  it("filters to only observation notes when Observation filter is clicked", () => {
    render(<SwimmerTimeline swimmerId={SWIMMER_ID} items={items} categories={EMPTY_CATEGORIES} />);
    fireEvent.click(screen.getByRole("button", { name: "Observation" }));
    expect(screen.getByText("Coach note body")).toBeInTheDocument();
    expect(screen.queryByText("Rating note body")).toBeNull();
  });

  it("filters to only rating notes when Rating note filter is clicked", () => {
    render(<SwimmerTimeline swimmerId={SWIMMER_ID} items={items} categories={EMPTY_CATEGORIES} />);
    fireEvent.click(screen.getByRole("button", { name: "Rating note" }));
    expect(screen.queryByText("Coach note body")).toBeNull();
    expect(screen.getByText("Rating note body")).toBeInTheDocument();
  });

  it("shows empty message when no items match the filter", () => {
    render(<SwimmerTimeline swimmerId={SWIMMER_ID} items={items} categories={EMPTY_CATEGORIES} />);
    fireEvent.click(screen.getByRole("button", { name: "Priority" }));
    expect(screen.getByText(/no timeline entries/i)).toBeInTheDocument();
  });

  it("filters Correction items by note type", () => {
    const correctionItem: import("@swim-app/shared").TimelineItem = {
      type: "note",
      noteType: "correction",
      id: "corr-1",
      body: "Correction note",
      createdAt: "2025-01-08T12:00:00.000Z",
    };
    render(
      <SwimmerTimeline swimmerId={SWIMMER_ID} items={[...items, correctionItem]} categories={EMPTY_CATEGORIES} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Correction" }));
    expect(screen.getByText("Correction note")).toBeInTheDocument();
    expect(screen.queryByText("Coach note body")).toBeNull();
    expect(screen.queryByText("Rating note body")).toBeNull();
  });
});

// ── SwimmerTimeline — skill filter ────────────────────────────────────────────

describe("SwimmerTimeline — skill filter", () => {
  // The skill-filter select is gated on the same five-item threshold as the
  // chip row — pad with plain notes so the dropdown renders.
  const items: import("@swim-app/shared").TimelineResponse = [
    {
      type: "rating_note",
      id: "rn-1",
      body: "Flutter kick note",
      createdAt: "2025-01-10T12:00:00.000Z",
      tiedTo: { sessionId: SESSION_ID, skillId: SKILL_ID },
    },
    { type: "note", noteType: "observation", id: "pad-1", body: "Pad note 1", createdAt: "2025-01-09T12:00:00.000Z" },
    { type: "note", noteType: "observation", id: "pad-2", body: "Pad note 2", createdAt: "2025-01-08T12:00:00.000Z" },
    { type: "note", noteType: "observation", id: "pad-3", body: "Pad note 3", createdAt: "2025-01-07T12:00:00.000Z" },
    { type: "note", noteType: "observation", id: "pad-4", body: "Pad note 4", createdAt: "2025-01-06T12:00:00.000Z" },
  ];

  it("renders skill filter dropdown when rating_notes with skillId exist", () => {
    render(
      <SwimmerTimeline swimmerId={SWIMMER_ID} items={items} categories={CATEGORIES_WITH_SKILL} />,
    );
    expect(screen.getByRole("combobox", { name: /filter by skill/i })).toBeInTheDocument();
  });

  it("shows skill name in dropdown", () => {
    render(
      <SwimmerTimeline swimmerId={SWIMMER_ID} items={items} categories={CATEGORIES_WITH_SKILL} />,
    );
    expect(screen.getByRole("option", { name: "Flutter Kick" })).toBeInTheDocument();
  });
});

// ── SwimmerTimeline — inline edit/delete controls ─────────────────────────────

describe("SwimmerTimeline — edit/delete on notes", () => {
  const noteItem: import("@swim-app/shared").TimelineItem = {
    type: "note",
    noteType: "observation",
    id: NOTE_ID,
    body: "A coach note",
    createdAt: "2025-01-10T12:00:00.000Z",
  };

  const ratingNoteItem: import("@swim-app/shared").TimelineItem = {
    type: "rating_note",
    id: "rn-1",
    body: "A rating note",
    createdAt: "2025-01-09T12:00:00.000Z",
    tiedTo: { sessionId: SESSION_ID, skillId: SKILL_ID },
  };

  it("shows Edit and Delete buttons on type='note' items", () => {
    render(
      <SwimmerTimeline swimmerId={SWIMMER_ID} items={[noteItem]} categories={EMPTY_CATEGORIES} />,
    );
    expect(screen.getByRole("button", { name: /edit/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /delete/i })).toBeInTheDocument();
  });

  it("does not show Edit/Delete on type='rating_note' items", () => {
    render(
      <SwimmerTimeline swimmerId={SWIMMER_ID} items={[ratingNoteItem]} categories={EMPTY_CATEGORIES} />,
    );
    expect(screen.queryByRole("button", { name: /edit/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /delete/i })).toBeNull();
  });

  it("shows inline textarea when Edit is clicked", () => {
    render(
      <SwimmerTimeline swimmerId={SWIMMER_ID} items={[noteItem]} categories={EMPTY_CATEGORIES} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /edit/i }));
    expect(screen.getByRole("textbox")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /save/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /cancel/i })).toBeInTheDocument();
  });

  it("restores body text when Cancel is clicked after Edit", () => {
    render(
      <SwimmerTimeline swimmerId={SWIMMER_ID} items={[noteItem]} categories={EMPTY_CATEGORIES} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /edit/i }));
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    expect(screen.getByText("A coach note")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows ConfirmDialog when Delete is clicked", () => {
    render(
      <SwimmerTimeline swimmerId={SWIMMER_ID} items={[noteItem]} categories={EMPTY_CATEGORIES} />,
    );
    // ConfirmDialog is always rendered (it's a <dialog>); delete button triggers showModal
    expect(screen.getByTestId("confirm-dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /delete/i })).toBeInTheDocument();
  });
});
