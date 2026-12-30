import { vi, describe, it, expect } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const mockRouterRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRouterRefresh }),
}));

const mockCreateNoteAction = vi.fn();

vi.mock("@/lib/actions/notes", () => ({
  createNoteAction: (...args: unknown[]) => mockCreateNoteAction(...args),
}));

import AddNoteForm from "../components/AddNoteForm/AddNoteForm";

const SWIMMER_ID = "aaaaaaaa-0000-0000-0000-000000000001";
const SKILL_ID = "dddddddd-0000-0000-0000-000000000004";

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
