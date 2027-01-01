import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { eq } from "drizzle-orm";

import { createApp } from "../../app";
import { lessons } from "../../db/schema";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  pickActiveSharedLocationIds,
  type TestUser,
} from "./helpers";

const app = createApp(pino({ level: "silent" }));
const DAY_MS = 24 * 60 * 60 * 1000;

let owner: TestUser;
const idByName: Record<string, string> = {};

beforeAll(async () => {
  owner = await createTestUser("past-list-owner");
  const locationId = (await pickActiveSharedLocationIds(1))[0]!;
  const rows = [
    { name: "upcoming", status: "approved", days: 20 },
    { name: "waiting", status: "pending", days: 21 },
    { name: "canceledAhead", status: "canceled", days: 22 },
    { name: "declinedAhead", status: "declined", days: 23 },
    { name: "expiredAhead", status: "expired", days: 24 },
    { name: "completed", status: "completed", days: -5 },
  ] as const;
  for (const row of rows) {
    const startsAt = new Date(Math.floor(Date.now() / DAY_MS) * DAY_MS + row.days * DAY_MS);
    const inserted = await adminDb()
      .insert(lessons)
      .values({
        householdId: owner.householdId,
        locationId,
        startsAt,
        durationMinutes: 30,
        type: "private",
        status: row.status,
        requestedBy: owner.userId,
      })
      .returning({ id: lessons.id });
    idByName[row.name] = inserted[0]!.id;
  }
});

afterAll(async () => {
  if (owner) {
    await adminDb().delete(lessons).where(eq(lessons.householdId, owner.householdId));
    await owner.cleanup();
  }
  await closeAdminDb();
});

function get(query: string) {
  return request(app).get(`/lessons?${query}`).set("Authorization", `Bearer ${owner.accessToken}`);
}

const ids = (body: { items: Array<{ id: string }> }) => body.items.map((lesson) => lesson.id);

describe("GET /lessons past and upcoming", () => {
  it("moves called-off lessons to Past right away, and keeps the rest upcoming", async () => {
    const upcoming = await get("filter=upcoming");
    expect(ids(upcoming.body)).toEqual([idByName.upcoming, idByName.waiting]);
    expect(upcoming.body.total).toBe(2);

    const past = await get("filter=past");
    expect(ids(past.body)).toEqual([
      idByName.expiredAhead,
      idByName.declinedAhead,
      idByName.canceledAhead,
      idByName.completed,
    ]);
    expect(past.body.total).toBe(4);
  });

  it("pages through Past without repeats or gaps", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await get(`filter=past&limit=1${cursor ? `&cursor=${cursor}` : ""}`);
      seen.push(...ids(page.body));
      cursor = page.body.nextCursor;
    } while (cursor && seen.length < 10);
    expect(seen).toHaveLength(4);
    expect(new Set(seen).size).toBe(4);
  });

  it.each(["garbage", "not a date|11111111-1111-4111-8111-111111111111", "2027-01-01|nope"])(
    "refuses the damaged cursor %s instead of crashing",
    async (raw) => {
      const cursor = raw === "garbage" ? raw : Buffer.from(raw).toString("base64url");
      const response = await get(`filter=past&cursor=${cursor}`);
      expect(response.status).toBe(422);
      expect(response.body.error).toBe("invalid_cursor");
    },
  );
});
