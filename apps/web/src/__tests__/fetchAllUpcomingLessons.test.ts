import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchAllUpcomingLessons } from "@/lib/api/lessons";

const makeLesson = (index: number) => ({
  id: `aaaaaaaa-0000-4000-8000-${String(index).padStart(12, "0")}`,
  locationId: "cccccccc-0000-4000-8000-000000000003",
  locationName: "Egret Park",
  startsAt: "2027-01-05T00:00:00.000Z",
  durationMinutes: 30,
  type: "private",
  status: "approved",
  swimmers: [],
  expiresAt: null,
  approvedAt: null,
  declinedAt: null,
  declineReason: null,
  movedAt: null,
  previousStartsAt: null,
  createdAt: "2026-12-01T00:00:00.000Z",
  batchId: null,
  batchMode: null,
});

afterEach(() => vi.unstubAllGlobals());

describe("fetchAllUpcomingLessons", () => {
  it("keeps asking until every lesson is loaded", async () => {
    const all = Array.from({ length: 62 }, (_, index) => makeLesson(index));
    const fetchMock = vi.fn(async (url: string) => {
      const query = new URL(url, "http://localhost").searchParams;
      const offset = Number(query.get("offset"));
      const items = all.slice(offset, offset + Number(query.get("limit")));
      return new Response(JSON.stringify({ items, total: all.length }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchAllUpcomingLessons("tok");
    expect(result.ok && result.data.map((lesson) => lesson.id)).toEqual(
      all.map((lesson) => lesson.id),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("fails as a whole when a page fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    expect(await fetchAllUpcomingLessons("tok")).toMatchObject({ ok: false });
  });
});
