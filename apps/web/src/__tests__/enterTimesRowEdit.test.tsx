import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type {
  CoachSwimmer,
  MeetEntryResponse,
  MeetSwimmerAgeGroupRow,
  MeetWithSwimsResponse,
  PbsBeforeMeetRow,
  StandardSetDetail,
} from "@swim-app/shared";

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
const { mockRouterPush, mockRouterRefresh, searchParamsMap } = vi.hoisted(() => ({
  mockRouterPush: vi.fn(),
  mockRouterRefresh: vi.fn(),
  searchParamsMap: new Map<string, string>(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRouterRefresh, push: mockRouterPush }),
  useSearchParams: () => ({
    get: (key: string) => searchParamsMap.get(key) ?? null,
  }),
}));

const { mockSaveSwimmerBatch } = vi.hoisted(() => ({
  mockSaveSwimmerBatch: vi.fn(),
}));
vi.mock("@/content/CoachEnterTimesContent/actions", () => ({
  saveSwimmerBatch: mockSaveSwimmerBatch,
}));

import CoachEnterTimesContent from "../content/CoachEnterTimesContent/CoachEnterTimesContent";

const MEET_ID = "11111111-0000-0000-0000-000000000001";
const SWIMMER_ID = "22222222-0000-0000-0000-000000000001";
const SWIM_ID = "33333333-0000-0000-0000-000000000001";
const STANDARD_SET_ID = "44444444-0000-0000-0000-000000000001";

const SWIMMER: CoachSwimmer = {
  id: SWIMMER_ID,
  firstName: "Riley",
  lastName: "Nguyen",
  age: 10,
  sex: "female",
  isPublic: false,
  memberNames: [],
  householdName: null,
  currentLeagues: [],
  clubs: [],
  lastLesson: null,
  nextLesson: null,
  birthMonthYear: "2015-06",
  createdAt: "2024-01-01T00:00:00Z",
  updatedAt: "2024-01-01T00:00:00Z",
};

const MEET: MeetWithSwimsResponse = {
  id: MEET_ID,
  name: "Winter Invite",
  startDate: "2025-12-06",
  endDate: "2025-12-06",
  course: "scy",
  standardSetId: STANDARD_SET_ID,
  createdAt: "2025-11-01T00:00:00Z",
  updatedAt: "2025-11-01T00:00:00Z",
  swims: [
    {
      id: SWIM_ID,
      swimmerId: SWIMMER_ID,
      swimmerFirstName: "Riley",
      swimmerLastName: "Nguyen",
      swimType: "meet",
      meetId: MEET_ID,
      meetName: "Winter Invite",
      meetStartDate: "2025-12-06",
      eventDistance: 50,
      eventStroke: "free",
      course: "scy",
      timeHundredths: 4000,
      timeString: "40.00",
      isDq: false,
      swumOn: "2025-12-06",
      createdAt: "2025-12-06T12:00:00Z",
    },
  ],
};

// Minimum shape — the cut logic branches on levels/qualifying but when the
// swimmer is outside every bracket (none defined here) the chips short-
// circuit, which is fine for these interaction tests.
const STANDARD_SET: StandardSetDetail = {
  id: STANDARD_SET_ID,
  key: "usa-swimming",
  name: "USA Swimming",
  kind: "levels",
  validFrom: "2024-09-01",
  validTo: "2028-08-31",
  levels: [],
  ageGroups: [],
  cuts: [],
};

const ENTRIES: MeetEntryResponse[] = [
  {
    id: "55555555-0000-0000-0000-000000000001",
    meetId: MEET_ID,
    swimmerId: SWIMMER_ID,
    createdAt: "2025-11-01T00:00:00Z",
  },
];
const PBS: PbsBeforeMeetRow[] = [{ swimmerId: SWIMMER_ID, personalBests: [] }];
const AGE_GROUPS: MeetSwimmerAgeGroupRow[] = [
  { swimmerId: SWIMMER_ID, ageGroupKey: null },
];

// Second swimmer so we can deep-link to a non-default one.
const SWIMMER_B_ID = "22222222-0000-0000-0000-000000000002";
const SWIMMER_B: CoachSwimmer = {
  ...SWIMMER,
  id: SWIMMER_B_ID,
  firstName: "Avery",
  lastName: "Kim",
};
const ENTRIES_TWO: MeetEntryResponse[] = [
  ENTRIES[0]!,
  {
    id: "55555555-0000-0000-0000-000000000002",
    meetId: MEET_ID,
    swimmerId: SWIMMER_B_ID,
    createdAt: "2025-11-01T00:00:00Z",
  },
];
const AGE_GROUPS_TWO: MeetSwimmerAgeGroupRow[] = [
  { swimmerId: SWIMMER_ID, ageGroupKey: null },
  { swimmerId: SWIMMER_B_ID, ageGroupKey: null },
];

beforeEach(() => {
  mockSaveSwimmerBatch.mockReset();
  mockSaveSwimmerBatch.mockResolvedValue({ status: "success" });
  mockRouterPush.mockReset();
  mockRouterRefresh.mockReset();
  searchParamsMap.clear();
});

describe("CoachEnterTimesContent — row-level editing", () => {
  it("renders the event <select> and TimeInput live on every saved row without a toggle", () => {
    render(
      <CoachEnterTimesContent
        meet={MEET}
        swimmers={[SWIMMER]}
        entries={ENTRIES}
        standardSet={STANDARD_SET}
        pbsBefore={PBS}
        swimmerAgeGroups={AGE_GROUPS}
      />,
    );
    // The event picker is a native combobox grouped by stroke, not a
    // disclosure-toggled panel. There's no "Change event" button.
    expect(screen.getByRole("combobox")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /change event/i })).toBeNull();
    // The TimeInput mounts straight away — minutes field is addressable.
    expect(screen.getByLabelText("Minutes")).toBeInTheDocument();
  });

  it("patches a saved swim with the new (distance, stroke) when the coach changes the event", async () => {
    const user = userEvent.setup();
    render(
      <CoachEnterTimesContent
        meet={MEET}
        swimmers={[SWIMMER]}
        entries={ENTRIES}
        standardSet={STANDARD_SET}
        pbsBefore={PBS}
        swimmerAgeGroups={AGE_GROUPS}
      />,
    );

    // Change the row's event directly on the native <select>.
    const combobox = screen.getByRole("combobox");
    expect(combobox).toHaveValue("50|free");
    await user.selectOptions(combobox, "100|back");
    expect(combobox).toHaveValue("100|back");

    // An "Unsaved" marker shows up next to the saved status — signal that
    // the row is dirty.
    expect(screen.getByText(/unsaved/i)).toBeInTheDocument();

    // Save. The server action must receive a patch with eventDistance/
    // eventStroke set and the original swim id.
    await user.click(screen.getByRole("button", { name: /save, next swimmer/i }));
    expect(mockSaveSwimmerBatch).toHaveBeenCalledTimes(1);
    const payload = mockSaveSwimmerBatch.mock.calls[0]![0] as {
      patches: Array<{ swimId: string; eventDistance?: number; eventStroke?: string }>;
      creates: unknown[];
      deletes: string[];
    };
    expect(payload.patches).toHaveLength(1);
    expect(payload.patches[0]).toMatchObject({
      swimId: SWIM_ID,
      eventDistance: 100,
      eventStroke: "back",
    });
    expect(payload.creates).toHaveLength(0);
    expect(payload.deletes).toHaveLength(0);
  });

  it("asks for confirmation before deleting a saved swim and only then adds it to deletes", async () => {
    const user = userEvent.setup();
    render(
      <CoachEnterTimesContent
        meet={MEET}
        swimmers={[SWIMMER]}
        entries={ENTRIES}
        standardSet={STANDARD_SET}
        pbsBefore={PBS}
        swimmerAgeGroups={AGE_GROUPS}
      />,
    );

    const deleteButton = screen.getByRole("button", { name: /^delete$/i });
    await user.click(deleteButton);

    // Inline confirm shows a "Delete this swim?" prompt plus Delete / Cancel.
    expect(screen.getByText(/delete this swim/i)).toBeInTheDocument();

    // Cancel path: the row stays, nothing marked for deletion.
    await user.click(screen.getByRole("button", { name: /^cancel$/i }));
    expect(screen.queryByText(/delete this swim/i)).toBeNull();

    // Confirm path: tap Delete → row disappears from the DOM, Save,
    // next swimmer fires with the swim id in `deletes`.
    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    await user.click(screen.getByRole("button", { name: /^delete$/i }));

    // The event combobox for the swim is gone now.
    expect(screen.queryByRole("combobox")).toBeNull();

    await user.click(screen.getByRole("button", { name: /save, next swimmer/i }));
    expect(mockSaveSwimmerBatch).toHaveBeenCalledTimes(1);
    const payload = mockSaveSwimmerBatch.mock.calls[0]![0] as {
      patches: unknown[];
      creates: unknown[];
      deletes: string[];
    };
    expect(payload.deletes).toEqual([SWIM_ID]);
    expect(payload.patches).toHaveLength(0);
    expect(payload.creates).toHaveLength(0);
  });

  it("opens the swimmer named in ?swimmer= and labels Save as 'Save changes' in edit mode", async () => {
    // Deep link: open Avery (the second entry) directly, in edit mode.
    searchParamsMap.set("swimmer", SWIMMER_B_ID);
    searchParamsMap.set("mode", "edit");
    const user = userEvent.setup();
    render(
      <CoachEnterTimesContent
        meet={MEET}
        swimmers={[SWIMMER, SWIMMER_B]}
        entries={ENTRIES_TWO}
        standardSet={STANDARD_SET}
        pbsBefore={PBS}
        swimmerAgeGroups={AGE_GROUPS_TWO}
      />,
    );

    // The panel heading names the active swimmer — we loaded Avery, not Riley.
    expect(screen.getByRole("heading", { name: /Avery's swims/i })).toBeInTheDocument();

    // Avery has no saved swims in the fixture, so the Save button starts
    // disabled. Add an event + a time, then confirm the label is the
    // edit-mode copy and that the router.push lands back on the meet page.
    await user.click(screen.getByRole("button", { name: /\+ add event/i }));
    const combobox = screen.getByRole("combobox");
    await user.selectOptions(combobox, "50|free");
    await user.click(screen.getByLabelText("Seconds"));
    await user.keyboard("40");
    await user.click(screen.getByLabelText("Hundredths"));
    await user.keyboard("00");

    const save = screen.getByRole("button", { name: /save changes/i });
    expect(save).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /save, next swimmer/i }),
    ).toBeNull();
    await user.click(save);

    expect(mockSaveSwimmerBatch).toHaveBeenCalledTimes(1);
    expect(mockRouterPush).toHaveBeenCalledWith(`/coach/meets/${MEET_ID}`);
  });

  it("appends a new row with the 'Choose event' placeholder and blocks Save until it's picked", async () => {
    // Open the non-Riley swimmer so the panel starts with no saved rows.
    searchParamsMap.set("swimmer", SWIMMER_B_ID);
    const user = userEvent.setup();
    render(
      <CoachEnterTimesContent
        meet={MEET}
        swimmers={[SWIMMER, SWIMMER_B]}
        entries={ENTRIES_TWO}
        standardSet={STANDARD_SET}
        pbsBefore={PBS}
        swimmerAgeGroups={AGE_GROUPS_TWO}
      />,
    );

    // "+ Add event" appends one blank row. The select's current value is
    // the empty-string placeholder ("Choose event"), the hint sits under
    // the controls, and Save, next swimmer is disabled.
    await user.click(screen.getByRole("button", { name: /\+ add event/i }));
    const combobox = screen.getByRole("combobox") as HTMLSelectElement;
    expect(combobox).toHaveValue("");
    const placeholder = combobox.querySelector('option[value=""]');
    expect(placeholder?.textContent).toMatch(/choose event/i);
    expect(screen.getByText(/pick an event to save this swim/i)).toBeInTheDocument();
    const save = screen.getByRole("button", { name: /save, next swimmer/i });
    expect(save).toBeDisabled();

    // Picking a real event clears the hint and enables Save (even with no
    // time yet — the server call is still gated by a non-null time or DQ,
    // but the control is no longer blocked by the empty event).
    await user.selectOptions(combobox, "100|back");
    expect(screen.queryByText(/pick an event to save this swim/i)).toBeNull();
    // The row still needs a time or DQ before an actual save succeeds, but
    // the picker no longer traps the whole form.
    expect(save).toBeEnabled();
  });

  it("falls back to the first not-entered swimmer when ?swimmer= points at an unknown id", () => {
    searchParamsMap.set("swimmer", "99999999-0000-0000-0000-000000000000");
    render(
      <CoachEnterTimesContent
        meet={MEET}
        swimmers={[SWIMMER, SWIMMER_B]}
        entries={ENTRIES_TWO}
        standardSet={STANDARD_SET}
        pbsBefore={PBS}
        swimmerAgeGroups={AGE_GROUPS_TWO}
      />,
    );
    // Avery is the first entry with no swims — she's the default when the
    // deep-link id doesn't match. Riley already has a saved 50 Free.
    expect(screen.getByRole("heading", { name: /Avery's swims/i })).toBeInTheDocument();
  });
});
