// patchParentHomePool must deserialize the 409 blocked-lessons envelope
// correctly. Both the hide 409 (`home_pool_hide_blocked`) and the
// address-change 409 (`home_pool_address_change_blocked`) ship the
// same {error, lessons[]} shape. Pre-fix the client called
// `response.json()` twice in the 409 branch — the second call rejected
// on the already-consumed stream, so the UI never saw the lessons list
// and showed a generic error instead of the dialog.

import { vi, describe, it, expect, beforeEach } from "vitest";

import { patchParentHomePool } from "../lib/api/households";

const mockFetch = vi.fn();
global.fetch = mockFetch as unknown as typeof fetch;

beforeEach(() => {
  mockFetch.mockReset();
});

function jsonResponseOnce(status: number, body: unknown): Response {
  let read = false;
  // Mirrors native fetch: json() throws on a second consume.
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      if (read) throw new TypeError("Body has already been consumed");
      read = true;
      return body;
    },
  } as unknown as Response;
}

describe("patchParentHomePool 409 responses", () => {
  const blockedLessons = [
    {
      lessonId: "11111111-1111-1111-1111-111111111111",
      startsAt: "2027-01-05T15:30:00.000Z",
      swimmerFirstNames: ["Avery"],
    },
    {
      lessonId: "22222222-2222-2222-2222-222222222222",
      startsAt: "2027-01-12T15:30:00.000Z",
      swimmerFirstNames: ["Avery", "Blake"],
    },
  ];

  it("surfaces the lesson list on an address-change block", async () => {
    mockFetch.mockResolvedValue(
      jsonResponseOnce(409, {
        error: "home_pool_address_change_blocked",
        lessons: blockedLessons,
      }),
    );
    const result = await patchParentHomePool("token", "pool-id", {
      address: "100 New St",
      city: "Irvine",
      state: "CA",
      zip: "92618",
    });
    expect(result.kind).toBe("blocked_by_lessons");
    if (result.kind !== "blocked_by_lessons") return;
    expect(result.blocked.lessons).toHaveLength(2);
    expect(result.blocked.lessons[0]?.swimmerFirstNames).toEqual(["Avery"]);
    expect(result.blocked.lessons[1]?.lessonId).toBe(
      "22222222-2222-2222-2222-222222222222",
    );
  });

  it("also handles the hide 409 shape (legacy error code)", async () => {
    mockFetch.mockResolvedValue(
      jsonResponseOnce(409, {
        error: "home_pool_hide_blocked",
        lessons: blockedLessons,
      }),
    );
    const result = await patchParentHomePool("token", "pool-id", {
      address: "100 New St",
      city: "Irvine",
      state: "CA",
      zip: "92618",
    });
    expect(result.kind).toBe("blocked_by_lessons");
    if (result.kind !== "blocked_by_lessons") return;
    expect(result.blocked.lessons).toHaveLength(2);
  });

  it("only consumes the response body once (guards against regression)", async () => {
    // The response object throws on a second json() call — if the
    // client regresses to reading twice, the test fails loudly.
    mockFetch.mockResolvedValue(
      jsonResponseOnce(409, {
        error: "home_pool_address_change_blocked",
        lessons: blockedLessons,
      }),
    );
    await expect(
      patchParentHomePool("token", "pool-id", { address: "x", city: "y", state: "CA", zip: "12345" }),
    ).resolves.toMatchObject({ kind: "blocked_by_lessons" });
  });

  it("falls back to the generic error when the 409 body is malformed", async () => {
    mockFetch.mockResolvedValue(
      jsonResponseOnce(409, { error: "home_pool_hide_blocked", lessons: "not an array" }),
    );
    const result = await patchParentHomePool("token", "pool-id", { name: "x" });
    expect(result.kind).toBe("error");
  });
});
