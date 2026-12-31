// The edit form together with its real server action, so the club list is
// checked on the whole path from the page to the API request.

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ParentSwimmer } from "@swim-app/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: "token" } } }) },
  }),
}));

import EditSwimmerContent from "../content/EditSwimmerContent";

const SWIMMER_ID = "aaaa0000-0000-4000-8000-000000000001";
const mockFetch = vi.fn();

function renderForm(otherClubName: string) {
  const swimmer: ParentSwimmer = {
    id: SWIMMER_ID,
    firstName: "Lily",
    lastName: "Carbajal",
    birthDate: "2020-04-01",
    sex: "female",
    isPublic: false,
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    clubs: [
      {
        id: "aaaa0000-0000-4000-8000-000000000002",
        swimmerId: SWIMMER_ID,
        clubId: null,
        otherClubName,
        createdAt: "2024-01-01T00:00:00.000Z",
        updatedAt: "2024-01-01T00:00:00.000Z",
      },
    ],
    currentLeagues: [],
  };
  render(<EditSwimmerContent swimmer={swimmer} householdRole="owner" colorIndex={0} clubs={[]} />);
}

function sentBody(): unknown {
  return JSON.parse((mockFetch.mock.calls[0]![1] as RequestInit).body as string);
}

function typeInto(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

beforeEach(() => {
  mockFetch.mockReset().mockResolvedValue({ status: 200 });
  vi.stubGlobal("fetch", mockFetch);
});
afterEach(() => vi.unstubAllGlobals());

describe("edit swimmer form", () => {
  it.each(["Local Club", "C".repeat(150)])(
    "renames a swimmer who has an unlisted club",
    async (clubName) => {
      renderForm(clubName);
      typeInto("First name", "Rose");
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
      await waitFor(() => expect(mockFetch).toHaveBeenCalled());
      expect(sentBody()).toEqual({ firstName: "Rose" });
    },
  );

  it("saves a new unlisted club name", async () => {
    renderForm("Local Club");
    typeInto("Club name", "Other Club");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(sentBody()).toEqual({ clubs: [{ otherClubName: "Other Club" }] });
  });

  it("keeps what was typed after an error, with a plain message", async () => {
    renderForm("Local Club");
    typeInto("First name", "Rose");
    typeInto("Last name", "");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Enter a last name.")).toBeInTheDocument();
    expect(screen.getByLabelText("First name")).toHaveValue("Rose");
    expect(screen.getByLabelText("Last name")).toHaveValue("");
    expect(screen.getByLabelText("Last name")).toHaveFocus();
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
