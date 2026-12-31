import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CoachSwimmer, StandardSetSummary } from "@swim-app/shared";

const { mockCreate, mockLoadCutSets, mockPush } = vi.hoisted(() => ({
  mockCreate: vi.fn(),
  mockLoadCutSets: vi.fn(),
  mockPush: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));
vi.mock("../content/CoachNewMeetContent/actions", () => ({
  createMeetWithEntries: mockCreate,
}));
vi.mock("@/lib/actions/cutSets", () => ({ loadCutSets: mockLoadCutSets }));

import CoachNewMeetContent from "../content/CoachNewMeetContent";

function swimmer(
  id: string,
  firstName: string,
  lastName: string,
): CoachSwimmer {
  return {
    id,
    firstName,
    lastName,
    age: 9,
    sex: "female",
    isPublic: false,
    memberNames: [],
    householdName: null,
    currentLeagues: [],
    clubs: [],
    lastLesson: null,
    nextLesson: null,
    birthMonthYear: "2017-01",
    createdAt: "2024-01-01T00:00:00Z",
    updatedAt: "2024-01-01T00:00:00Z",
  };
}

function cutSet(id: string, name: string, validTo: string): StandardSetSummary {
  return {
    id,
    key: "usa-swimming",
    name,
    kind: "levels",
    validFrom: "2024-09-01",
    validTo,
    ageGroups: [],
  };
}

function renderForm(): void {
  render(
    <CoachNewMeetContent
      swimmers={[
        swimmer("maya", "Maya", "Reyes"),
        swimmer("nina", "Nina", "Adams"),
      ]}
      groups={[{ league: "summer_league", swimmerIds: ["nina"] }]}
      standardSets={[
        cutSet("set-1", "USA Swimming Motivational", "2028-08-31"),
      ]}
      todayIso="2026-12-30"
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCreate.mockResolvedValue({ status: "success", meetId: "new-meet" });
  mockLoadCutSets.mockResolvedValue(null);
});

describe("new meet", () => {
  it("creates the meet with the picked swimmers and goes on to enter times", async () => {
    const user = userEvent.setup();
    renderForm();
    expect(
      screen.getByText(
        /Picked for you from the date\. Valid to Aug 31, 2028\./,
      ),
    ).toBeVisible();
    await user.type(screen.getByLabelText("Meet name"), "Winter Splash");
    await user.click(screen.getByRole("button", { name: /^Seahawks/ }));
    expect(screen.getByText("1 picked")).toBeInTheDocument();
    const groups = within(screen.getByRole("group", { name: "Add a group" }));
    expect(
      groups.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["Everyone2", "Seahawks1"]);
    await user.click(
      screen.getByRole("button", { name: "Create and enter times" }),
    );

    expect(mockCreate).toHaveBeenCalledWith({
      name: "Winter Splash",
      startDate: "2026-12-30",
      endDate: "2026-12-30",
      course: "scy",
      standardSetId: "set-1",
      entries: ["nina"],
    });
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith("/coach/meets/new-meet/enter"),
    );
  });

  it("goes back to the list when times come later", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.type(screen.getByLabelText("Meet name"), "Winter Splash");
    await user.click(
      screen.getByRole("button", { name: "Save, add times later" }),
    );
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/coach/meets"));
  });

  it("asks for a name before saving", async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(
      screen.getByRole("button", { name: "Create and enter times" }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Add a meet name.");
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("follows the date: age groups and the cut set change with it", async () => {
    mockLoadCutSets.mockResolvedValue([
      cutSet("set-2", "USA Swimming 2029", "2032-08-31"),
    ]);
    renderForm();
    expect(screen.getAllByText("Girls 9-10")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("Date"), {
      target: { value: "2029-01-20" },
    });
    expect(screen.getAllByText("Girls 11-12")).toHaveLength(2);
    expect(await screen.findByText("USA Swimming 2029")).toBeInTheDocument();
  });

  it("adds and removes a last day for a longer meet", async () => {
    const user = userEvent.setup();
    renderForm();
    expect(screen.getByText("Same day")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "+ Multi-day meet" }));
    expect(screen.getByLabelText("Last day")).toHaveValue("2026-12-30");
    await user.click(screen.getByRole("button", { name: "One-day meet" }));
    expect(screen.queryByLabelText("Last day")).toBeNull();
  });

  it("keeps the set the coach chose while a new year is being typed", async () => {
    const both = [
      cutSet("set-1", "USA Swimming Motivational", "2028-08-31"),
      {
        ...cutSet("set-9", "Junior Olympics Qualifying", "2028-08-31"),
        key: "jo",
      },
    ];
    mockLoadCutSets.mockResolvedValue(both);
    const user = userEvent.setup();
    renderForm();
    const date = screen.getByLabelText("Date");
    fireEvent.change(date, { target: { value: "2027-01-10" } });
    await user.click(await screen.findByRole("button", { name: "Change" }));
    await user.selectOptions(screen.getByRole("combobox"), "set-9");

    mockLoadCutSets.mockClear();
    fireEvent.change(date, { target: { value: "0002-01-10" } });
    expect(mockLoadCutSets).not.toHaveBeenCalled();
    fireEvent.change(date, { target: { value: "2027-02-10" } });
    await waitFor(() =>
      expect(mockLoadCutSets).toHaveBeenCalledWith("2027-02-10"),
    );
    expect(screen.getByText("Junior Olympics Qualifying")).toBeInTheDocument();
    expect(screen.queryByText(/picked for you/i)).toBeNull();
  });
});
