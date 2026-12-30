import { vi, describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import pino from "pino";

// ── IDs ───────────────────────────────────────────────────────────────────────

const PROFILE_COACH_ID = "aaaaaaaa-0000-0000-0000-000000000001";
const PROFILE_PARENT_ID = "bbbbbbbb-0000-0000-0000-000000000002";
const SWIMMER_ID = "cccccccc-0000-0000-0000-000000000003";
const MEET_ID = "dddddddd-0000-0000-0000-000000000004";
const SWIM_ID = "eeeeeeee-0000-0000-0000-000000000005";

const now = new Date("2025-06-15T12:00:00.000Z");

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { mockGetUser, mockDbSelect, mockDbInsert, mockDbUpdate, mockDbDelete, mockDbTransaction } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockDbSelect: vi.fn(),
  mockDbInsert: vi.fn(),
  mockDbUpdate: vi.fn(),
  mockDbDelete: vi.fn(),
  mockDbTransaction: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({
  supabase: { auth: { getUser: mockGetUser } },
}));

vi.mock("../db/client", () => ({
  db: {
    select: mockDbSelect,
    insert: mockDbInsert,
    update: mockDbUpdate,
    delete: mockDbDelete,
    transaction: mockDbTransaction,
  },
}));

import { createApp } from "../app";

const logger = pino({ level: "silent" });
const app = createApp(logger);

// ── Fixtures ──────────────────────────────────────────────────────────────────

const profileCoach = {
  id: PROFILE_COACH_ID,
  role: "coach" as const,
  fullName: "Coach",
  phone: null,
  ageAttestedAt: now,
  disabledAt: null,
  createdAt: now,
  updatedAt: now,
};

const profileParent = {
  id: PROFILE_PARENT_ID,
  role: "parent" as const,
  fullName: "Parent",
  phone: null,
  ageAttestedAt: now,
  disabledAt: null,
  createdAt: now,
  updatedAt: now,
};

type AnyProfile = { id: string; role: string; [key: string]: unknown };

function authAs(profile: AnyProfile) {
  mockGetUser.mockResolvedValue({
    data: { user: { id: profile.id, email: "user@example.com", email_confirmed_at: "2026-10-26T17:00:00.000Z" } },
    error: null,
  });
}

function requireUserSelect(profile: AnyProfile) {
  const where = vi.fn().mockResolvedValue([profile]);
  return { from: vi.fn().mockReturnValue({ where }) };
}

function swimmerExistsSelect(found: boolean) {
  const limit = vi.fn().mockResolvedValue(found ? [{ id: SWIMMER_ID }] : []);
  const where = vi.fn().mockReturnValue({ limit });
  return { from: vi.fn().mockReturnValue({ where }) };
}

function meetSelect(row: {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  course: "scy" | "scm" | "lcm";
  createdAt: Date;
  updatedAt: Date;
} | null) {
  const limit = vi.fn().mockResolvedValue(row ? [row] : []);
  const where = vi.fn().mockReturnValue({ limit });
  return { from: vi.fn().mockReturnValue({ where }) };
}


const STANDARD_SET_ID = "ffffffff-0000-0000-0000-000000000006";

const baseMeetRow = {
  id: MEET_ID,
  name: "Summer Champs",
  startDate: "2025-06-01",
  endDate: "2025-06-01",
  course: "scy" as const,
  standardSetId: STANDARD_SET_ID,
  createdAt: now,
  updatedAt: now,
};

const baseSwimRow = {
  id: SWIM_ID,
  swimmerId: SWIMMER_ID,
  swimType: "meet" as const,
  meetId: MEET_ID,
  eventDistance: 100,
  eventStroke: "free" as const,
  course: "scy" as const,
  timeHundredths: 5830,
  isDq: false,
  swumOn: "2025-06-01",
  createdAt: now,
  updatedAt: now,
};

beforeEach(() => {
  vi.clearAllMocks();
});

// ── GET /coach/meets ──────────────────────────────────────────────────────────

describe("GET /coach/meets", () => {
  it("returns the meet list the loader builds", async () => {
    authAs(profileCoach);
    const where = (rows: unknown[]) => vi.fn().mockResolvedValue(rows);
    const joined = (rows: unknown[]) => ({
      from: vi.fn().mockReturnValue({ innerJoin: vi.fn().mockReturnValue({ where: where(rows) }) }),
    });
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach))
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({ orderBy: vi.fn().mockResolvedValue([baseMeetRow]) }),
      })
      .mockReturnValueOnce(joined([{ ...baseSwimRow, birthDate: "2015-01-01", sex: "female" }]))
      .mockReturnValueOnce(joined([]))
      // No standard sets, so the level, age-group and cut queries never run.
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({ orderBy: vi.fn().mockResolvedValue([]) }),
        }),
      });

    const res = await request(app)
      .get("/coach/meets")
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({
      id: MEET_ID,
      name: "Summer Champs",
      swimCount: 1,
      swimmerCount: 1,
      enteredCount: 1,
    });
    expect(JSON.stringify(res.body)).not.toContain("2015-01-01");
  });

  it("returns empty array and skips count query when no meets", async () => {
    authAs(profileCoach);
    const orderBy = vi.fn().mockResolvedValue([]);
    const from = vi.fn().mockReturnValue({ orderBy });
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach))
      .mockReturnValueOnce({ from });

    const res = await request(app)
      .get("/coach/meets")
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("returns 403 for parent", async () => {
    authAs(profileParent);
    mockDbSelect.mockReturnValueOnce(requireUserSelect(profileParent));

    const res = await request(app)
      .get("/coach/meets")
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(403);
  });
});

// ── DELETE /coach/meets/:id/entries/:swimmerId ────────────────────────────────

describe("DELETE /coach/meets/:id/entries/:swimmerId", () => {
  function setUpEntry(options: { recordedSwims: unknown[]; removed: unknown[] }) {
    authAs(profileCoach);
    mockDbSelect.mockReturnValueOnce(requireUserSelect(profileCoach));
    const returning = vi.fn().mockResolvedValue(options.removed);
    const remove = vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ returning }) });
    const limit = vi.fn().mockResolvedValue(options.recordedSwims);
    const select = vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit }) }),
    });
    mockDbTransaction.mockImplementation((run: (tx: unknown) => unknown) =>
      Promise.resolve(run({ select, delete: remove })),
    );
    return { remove };
  }

  const skip = () =>
    request(app)
      .delete(`/coach/meets/${MEET_ID}/entries/${SWIMMER_ID}`)
      .set("Authorization", "Bearer token");

  it("takes a swimmer who didn't swim off the meet", async () => {
    setUpEntry({ recordedSwims: [], removed: [{ id: SWIM_ID }] });
    expect((await skip()).status).toBe(204);
  });

  it("refuses when the swimmer already has a swim, and deletes nothing", async () => {
    const { remove } = setUpEntry({ recordedSwims: [{ id: SWIM_ID }], removed: [] });
    const res = await skip();
    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "swimmer_has_swims" });
    expect(remove).not.toHaveBeenCalled();
  });

  it("returns 404 when the swimmer isn't on the meet", async () => {
    setUpEntry({ recordedSwims: [], removed: [] });
    expect((await skip()).status).toBe(404);
  });
});

// ── POST /coach/meets ─────────────────────────────────────────────────────────

describe("POST /coach/meets", () => {
  it("creates a meet and returns 201", async () => {
    authAs(profileCoach);
    // standardSets default-resolution query when the body omits standardSetId.
    const standardSetsLimit = vi.fn().mockResolvedValue([{ id: STANDARD_SET_ID }]);
    const standardSetsWhere = vi.fn().mockReturnValue({ limit: standardSetsLimit });
    const standardSetsFrom = vi.fn().mockReturnValue({ where: standardSetsWhere });
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach)) // coachRouter requireUser
      .mockReturnValueOnce({ from: standardSetsFrom });     // standard set default lookup

    // db.transaction invokes the callback with a tx that routes insert(meets)
    // through the mocked returning([baseMeetRow]). No entries → no second insert.
    const returning = vi.fn().mockResolvedValue([baseMeetRow]);
    const values = vi.fn().mockReturnValue({ returning });
    const txInsert = vi.fn().mockReturnValue({ values });
    mockDbTransaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
      return callback({ insert: txInsert });
    });

    const res = await request(app)
      .post("/coach/meets")
      .set("Authorization", "Bearer token")
      .send({ name: "Summer Champs", startDate: "2025-06-01", endDate: "2025-06-01", course: "scy" });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: "Summer Champs", course: "scy", standardSetId: STANDARD_SET_ID });
  });

  it("returns 422 for missing required fields", async () => {
    authAs(profileCoach);
    mockDbSelect.mockReturnValueOnce(requireUserSelect(profileCoach));

    const res = await request(app)
      .post("/coach/meets")
      .set("Authorization", "Bearer token")
      .send({ name: "Summer Champs" });

    expect(res.status).toBe(422);
  });
});

// ── DELETE /coach/meets/:id ───────────────────────────────────────────────────

describe("DELETE /coach/meets/:id", () => {
  it("cascade deletes swims and returns deletedSwims count", async () => {
    authAs(profileCoach);
    mockDbSelect.mockReturnValueOnce(requireUserSelect(profileCoach));
    const swimsReturning = vi.fn().mockResolvedValue([{ id: SWIM_ID }]);
    const swimsWhere = vi.fn().mockReturnValue({ returning: swimsReturning });
    const meetReturning = vi.fn().mockResolvedValue([{ id: MEET_ID }]);
    const meetWhere = vi.fn().mockReturnValue({ returning: meetReturning });
    mockDbDelete
      .mockReturnValueOnce({ where: swimsWhere })
      .mockReturnValueOnce({ where: meetWhere });
    mockDbTransaction.mockImplementationOnce(async (callback: (tx: typeof import("../db/client").db) => Promise<unknown>) =>
      callback({ delete: mockDbDelete } as unknown as typeof import("../db/client").db),
    );

    const res = await request(app)
      .delete(`/coach/meets/${MEET_ID}`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, deletedSwims: 1 });
  });

  it("returns 200 with deletedSwims 0 when meet has no swims", async () => {
    authAs(profileCoach);
    mockDbSelect.mockReturnValueOnce(requireUserSelect(profileCoach));
    const swimsReturning = vi.fn().mockResolvedValue([]);
    const swimsWhere = vi.fn().mockReturnValue({ returning: swimsReturning });
    const meetReturning = vi.fn().mockResolvedValue([{ id: MEET_ID }]);
    const meetWhere = vi.fn().mockReturnValue({ returning: meetReturning });
    mockDbDelete
      .mockReturnValueOnce({ where: swimsWhere })
      .mockReturnValueOnce({ where: meetWhere });
    mockDbTransaction.mockImplementationOnce(async (callback: (tx: typeof import("../db/client").db) => Promise<unknown>) =>
      callback({ delete: mockDbDelete } as unknown as typeof import("../db/client").db),
    );

    const res = await request(app)
      .delete(`/coach/meets/${MEET_ID}`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, deletedSwims: 0 });
  });

  it("returns 404 when meet does not exist", async () => {
    authAs(profileCoach);
    mockDbSelect.mockReturnValueOnce(requireUserSelect(profileCoach));
    const swimsReturning = vi.fn().mockResolvedValue([]);
    const swimsWhere = vi.fn().mockReturnValue({ returning: swimsReturning });
    const meetReturning = vi.fn().mockResolvedValue([]);
    const meetWhere = vi.fn().mockReturnValue({ returning: meetReturning });
    mockDbDelete
      .mockReturnValueOnce({ where: swimsWhere })
      .mockReturnValueOnce({ where: meetWhere });
    mockDbTransaction.mockImplementationOnce(async (callback: (tx: typeof import("../db/client").db) => Promise<unknown>) =>
      callback({ delete: mockDbDelete } as unknown as typeof import("../db/client").db),
    );

    const res = await request(app)
      .delete(`/coach/meets/${MEET_ID}`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(404);
  });
});

// ── GET /coach/meets/:id ──────────────────────────────────────────────────────

function pbGroupBySelect(rows: Array<{ eventDistance: number; eventStroke: string; course: string; timeHundredths: number }>) {
  const groupBy = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ groupBy });
  return { from: vi.fn().mockReturnValue({ where }) };
}

function swimsWhereSelect(rows: typeof baseSwimRow[]) {
  const orderBy = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ orderBy });
  const innerJoin = vi.fn().mockReturnValue({ where });
  return { from: vi.fn().mockReturnValue({ innerJoin }) };
}

describe("GET /coach/meets/:id", () => {
  it("returns 200 with meet data and swims array", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach)) // coachRouter requireUser (once)
      .mockReturnValueOnce(meetSelect(baseMeetRow))
      .mockReturnValueOnce(swimsWhereSelect([baseSwimRow]));

    const res = await request(app)
      .get(`/coach/meets/${MEET_ID}`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: MEET_ID, name: "Summer Champs" });
    expect(res.body.swims).toHaveLength(1);
    expect(res.body.swims[0]).toMatchObject({ id: SWIM_ID, eventDistance: 100, eventStroke: "free" });
  });

  it("returns 404 when meet not found", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach)) // coachRouter requireUser (once)
      .mockReturnValueOnce(meetSelect(null));

    const res = await request(app)
      .get(`/coach/meets/${MEET_ID}`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(404);
  });
});

// ── POST /coach/meets/:id/swims (batch) ───────────────────────────────────────

describe("POST /coach/meets/:id/swims (batch)", () => {
  const baseRow = {
    swimmerId: SWIMMER_ID,
    eventDistance: 100,
    eventStroke: "free" as const,
    course: "scy" as const,
    timeString: "58.30",
    swumOn: "2025-06-01",
  };

  function activeSwimmersSelect(ids: string[]) {
    const where = vi.fn().mockResolvedValue(ids.map((id) => ({ id })));
    return { from: vi.fn().mockReturnValue({ where }) };
  }

  function existingSwimsSelect(
    rows: Array<{
      swimmerId: string;
      eventDistance: number;
      eventStroke: string;
      course: string;
      timeHundredths: number;
    }>,
  ) {
    const where = vi.fn().mockResolvedValue(rows);
    return { from: vi.fn().mockReturnValue({ where }) };
  }

  it("inserts every row in one transaction when all validate", async () => {
    authAs(profileCoach);
    const insertValues = vi.fn().mockResolvedValue([]);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach))
      .mockReturnValueOnce(meetSelect(baseMeetRow))
      .mockReturnValueOnce(activeSwimmersSelect([SWIMMER_ID]))
      .mockReturnValueOnce(existingSwimsSelect([]));
    mockDbTransaction.mockImplementation(async (cb) => {
      await cb({ insert: () => ({ values: insertValues }) });
    });

    const res = await request(app)
      .post(`/coach/meets/${MEET_ID}/swims`)
      .set("Authorization", "Bearer token")
      .send({ rows: [baseRow, { ...baseRow, timeString: "59.00" }] });

    expect(res.status).toBe(201);
    expect(res.body.inserted).toBe(2);
    expect(mockDbTransaction).toHaveBeenCalledTimes(1);
    expect(insertValues).toHaveBeenCalledTimes(1);
  });

  it("rejects the whole batch and returns per-row errors when any row fails", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach))
      .mockReturnValueOnce(meetSelect(baseMeetRow))
      .mockReturnValueOnce(activeSwimmersSelect([SWIMMER_ID]))
      .mockReturnValueOnce(existingSwimsSelect([]));

    const res = await request(app)
      .post(`/coach/meets/${MEET_ID}/swims`)
      .set("Authorization", "Bearer token")
      .send({
        rows: [
          baseRow, // ok
          { ...baseRow, timeString: "not-a-time" }, // invalid_time at index 1
        ],
      });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("batch_validation_failed");
    expect(res.body.rowErrors).toEqual([{ index: 1, error: "invalid_time" }]);
    // Transaction never started.
    expect(mockDbTransaction).not.toHaveBeenCalled();
  });

  it("flags intra-batch duplicates (same quad twice in the same batch)", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach))
      .mockReturnValueOnce(meetSelect(baseMeetRow))
      .mockReturnValueOnce(activeSwimmersSelect([SWIMMER_ID]))
      .mockReturnValueOnce(existingSwimsSelect([]));

    const res = await request(app)
      .post(`/coach/meets/${MEET_ID}/swims`)
      .set("Authorization", "Bearer token")
      .send({ rows: [baseRow, baseRow] });

    expect(res.status).toBe(422);
    expect(res.body.rowErrors).toEqual([{ index: 1, error: "duplicate_swim" }]);
  });

  it("flags rows whose swumOn is before the meet date", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach))
      .mockReturnValueOnce(meetSelect({ ...baseMeetRow, startDate: "2025-06-10", endDate: "2025-06-10" }))
      .mockReturnValueOnce(activeSwimmersSelect([SWIMMER_ID]))
      .mockReturnValueOnce(existingSwimsSelect([]));

    const res = await request(app)
      .post(`/coach/meets/${MEET_ID}/swims`)
      .set("Authorization", "Bearer token")
      .send({ rows: [{ ...baseRow, swumOn: "2025-06-01" }] });

    expect(res.status).toBe(422);
    expect(res.body.rowErrors).toEqual([{ index: 0, error: "swum_on_out_of_range" }]);
  });
});

// ── POST /coach/swimmers/:id/meet-swims ───────────────────────────────────────

// After ADR 0045: `swimType="practice"` is no longer accepted. Every POST
// goes through the meet-required path and runs a duplicate-swim check before
// insert.

function duplicateSelect(found: boolean) {
  const limit = vi.fn().mockResolvedValue(found ? [{ id: "existing" }] : []);
  const where = vi.fn().mockReturnValue({ limit });
  return { from: vi.fn().mockReturnValue({ where }) };
}

describe("POST /coach/swimmers/:id/meet-swims", () => {
  const validBody = {
    meetId: MEET_ID,
    eventDistance: 100,
    eventStroke: "free" as const,
    course: "scy" as const,
    timeString: "58.30",
    swumOn: "2025-06-01",
  };

  it("creates a meet swim and returns 201", async () => {
    authAs(profileCoach);
    const returning = vi.fn().mockResolvedValue([baseSwimRow]);
    const values = vi.fn().mockReturnValue({ returning });
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach))
      .mockReturnValueOnce(swimmerExistsSelect(true))
      .mockReturnValueOnce(meetSelect(baseMeetRow))
      .mockReturnValueOnce(duplicateSelect(false));
    mockDbInsert.mockReturnValue({ values });

    const res = await request(app)
      .post(`/coach/swimmers/${SWIMMER_ID}/meet-swims`)
      .set("Authorization", "Bearer token")
      .send(validBody);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      eventDistance: 100,
      eventStroke: "free",
      timeString: "58.30",
    });
  });

  it("returns 422 when meetId is missing (meets are required)", async () => {
    authAs(profileCoach);
    mockDbSelect.mockReturnValueOnce(requireUserSelect(profileCoach));

    const res = await request(app)
      .post(`/coach/swimmers/${SWIMMER_ID}/meet-swims`)
      .set("Authorization", "Bearer token")
      .send({
        eventDistance: 100,
        eventStroke: "free",
        course: "scy",
        timeString: "58.30",
        swumOn: "2025-06-01",
      });

    expect(res.status).toBe(422);
  });

  it("returns 422 when swimType='practice' is sent (rejected)", async () => {
    authAs(profileCoach);
    mockDbSelect.mockReturnValueOnce(requireUserSelect(profileCoach));

    const res = await request(app)
      .post(`/coach/swimmers/${SWIMMER_ID}/meet-swims`)
      .set("Authorization", "Bearer token")
      .send({
        swimType: "practice",
        eventDistance: 100,
        eventStroke: "free",
        course: "scy",
        timeString: "58.30",
        swumOn: "2025-06-15",
      });

    // No meetId → schema fails. Practice path is gone.
    expect(res.status).toBe(422);
  });

  it("returns 422 for invalid event (IM at 50 yards)", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach))
      .mockReturnValueOnce(swimmerExistsSelect(true));

    const res = await request(app)
      .post(`/coach/swimmers/${SWIMMER_ID}/meet-swims`)
      .set("Authorization", "Bearer token")
      .send({ ...validBody, eventDistance: 50, eventStroke: "im" });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("invalid_event");
  });

  it("returns 422 for invalid time string", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach))
      .mockReturnValueOnce(swimmerExistsSelect(true));

    const res = await request(app)
      .post(`/coach/swimmers/${SWIMMER_ID}/meet-swims`)
      .set("Authorization", "Bearer token")
      .send({ ...validBody, timeString: "not-a-time" });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("invalid_time");
  });

  it("returns 404 when swimmer not found", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach))
      .mockReturnValueOnce(swimmerExistsSelect(false));

    const res = await request(app)
      .post(`/coach/swimmers/${SWIMMER_ID}/meet-swims`)
      .set("Authorization", "Bearer token")
      .send(validBody);

    expect(res.status).toBe(404);
  });

  it("returns 422 when swumOn is outside meet date range", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach))
      .mockReturnValueOnce(swimmerExistsSelect(true))
      .mockReturnValueOnce(meetSelect({ ...baseMeetRow, startDate: "2025-06-10", endDate: "2025-06-10" }));

    const res = await request(app)
      .post(`/coach/swimmers/${SWIMMER_ID}/meet-swims`)
      .set("Authorization", "Bearer token")
      .send({ ...validBody, swumOn: "2025-06-01" });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("swum_on_out_of_range");
  });

  it("returns 422 duplicate_swim when the same (swimmer+event+course+time) exists", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach))
      .mockReturnValueOnce(swimmerExistsSelect(true))
      .mockReturnValueOnce(meetSelect(baseMeetRow))
      .mockReturnValueOnce(duplicateSelect(true));

    const res = await request(app)
      .post(`/coach/swimmers/${SWIMMER_ID}/meet-swims`)
      .set("Authorization", "Bearer token")
      .send(validBody);

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("duplicate_swim");
  });
});

// ── GET /coach/swimmers/:id/meet-swims ────────────────────────────────────────

describe("GET /coach/swimmers/:id/meet-swims", () => {
  it("returns swims and personal bests for meet swims only", async () => {
    authAs(profileCoach);
    const practiceSwimRow = {
      ...baseSwimRow,
      id: "ff000000-0000-0000-0000-000000000099",
      swimType: "practice" as const,
      meetId: null,
      timeHundredths: 6000,
      meetName: null,
      meetStartDate: null,
    };
    const meetSwimRow = {
      ...baseSwimRow,
      meetName: "Summer Champs",
      meetStartDate: "2025-06-01",
    };
    const orderBy = vi.fn().mockResolvedValue([meetSwimRow, practiceSwimRow]);
    const leftJoin = vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ orderBy }) });
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach)) // coachRouter requireUser (once)
      .mockReturnValueOnce(swimmerExistsSelect(true))
      .mockReturnValueOnce({ from: vi.fn().mockReturnValue({ leftJoin }) })
      .mockReturnValueOnce(pbGroupBySelect([{ eventDistance: 100, eventStroke: "free", course: "scy", timeHundredths: 5830 }]));

    const res = await request(app)
      .get(`/coach/swimmers/${SWIMMER_ID}/meet-swims`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(200);
    expect(res.body.swims).toHaveLength(2);
    // Personal bests should only include the meet swim, not the practice swim
    expect(res.body.personalBests).toHaveLength(1);
    expect(res.body.personalBests[0].timeString).toBe("58.30");
  });
});

// ── PATCH /coach/swimmers/:id/meet-swims/:swimId ──────────────────────────────

describe("PATCH /coach/swimmers/:id/meet-swims/:swimId", () => {
  function existingSwimSelect(row: typeof baseSwimRow | null) {
    const limit = vi.fn().mockResolvedValue(row ? [row] : []);
    const where = vi.fn().mockReturnValue({ limit });
    return { from: vi.fn().mockReturnValue({ where }) };
  }

  it("updates timeString and returns 200 with updated swim", async () => {
    authAs(profileCoach);
    const updatedRow = { ...baseSwimRow, timeHundredths: 5750 };
    const returning = vi.fn().mockResolvedValue([updatedRow]);
    const where = vi.fn().mockReturnValue({ returning });
    const set = vi.fn().mockReturnValue({ where });
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach)) // coachRouter requireUser (once)
      .mockReturnValueOnce(swimmerExistsSelect(true))
      .mockReturnValueOnce(existingSwimSelect(baseSwimRow))
      .mockReturnValueOnce(meetSelect(baseMeetRow)); // fetch meet for response
    mockDbUpdate.mockReturnValue({ set });

    const res = await request(app)
      .patch(`/coach/swimmers/${SWIMMER_ID}/meet-swims/${SWIM_ID}`)
      .set("Authorization", "Bearer token")
      .send({ timeString: "57.50" });

    expect(res.status).toBe(200);
    expect(res.body.timeString).toBe("57.50");
  });

  it("returns 422 for invalid event on patch", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach)) // coachRouter requireUser (once)
      .mockReturnValueOnce(swimmerExistsSelect(true))
      .mockReturnValueOnce(existingSwimSelect(baseSwimRow));

    const res = await request(app)
      .patch(`/coach/swimmers/${SWIMMER_ID}/meet-swims/${SWIM_ID}`)
      .set("Authorization", "Bearer token")
      .send({ eventDistance: 50, eventStroke: "im" });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("invalid_event");
  });

  it("returns 422 for invalid time string on patch", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach)) // coachRouter requireUser (once)
      .mockReturnValueOnce(swimmerExistsSelect(true))
      .mockReturnValueOnce(existingSwimSelect(baseSwimRow));

    const res = await request(app)
      .patch(`/coach/swimmers/${SWIMMER_ID}/meet-swims/${SWIM_ID}`)
      .set("Authorization", "Bearer token")
      .send({ timeString: "not-valid" });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("invalid_time");
  });

  it("returns 404 when swim belongs to a different swimmer", async () => {
    authAs(profileCoach);
    const differentSwimRow = { ...baseSwimRow, swimmerId: "xxxxxxxx-0000-0000-0000-000000000099" };
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach)) // coachRouter requireUser (once)
      .mockReturnValueOnce(swimmerExistsSelect(true))
      .mockReturnValueOnce(existingSwimSelect(differentSwimRow));

    const res = await request(app)
      .patch(`/coach/swimmers/${SWIMMER_ID}/meet-swims/${SWIM_ID}`)
      .set("Authorization", "Bearer token")
      .send({ timeString: "57.50" });

    expect(res.status).toBe(404);
  });

  it("returns 422 when patching swumOn outside meet date range", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach)) // coachRouter requireUser (once)
      .mockReturnValueOnce(swimmerExistsSelect(true))
      .mockReturnValueOnce(existingSwimSelect(baseSwimRow))
      .mockReturnValueOnce(meetSelect({ ...baseMeetRow, startDate: "2025-06-10", endDate: "2025-06-10" }));

    const res = await request(app)
      .patch(`/coach/swimmers/${SWIMMER_ID}/meet-swims/${SWIM_ID}`)
      .set("Authorization", "Bearer token")
      .send({ swumOn: "2025-05-01" });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("swum_on_out_of_range");
  });

  it("returns 422 for empty body", async () => {
    authAs(profileCoach);
    mockDbSelect.mockReturnValueOnce(requireUserSelect(profileCoach));

    const res = await request(app)
      .patch(`/coach/swimmers/${SWIMMER_ID}/meet-swims/${SWIM_ID}`)
      .set("Authorization", "Bearer token")
      .send({});

    expect(res.status).toBe(422);
  });
});

// ── DELETE /coach/swimmers/:id/meet-swims/:swimId ─────────────────────────────

describe("DELETE /coach/swimmers/:id/meet-swims/:swimId", () => {
  function swimByIdSelect(row: { id: string; swimmerId: string } | null) {
    const limit = vi.fn().mockResolvedValue(row ? [row] : []);
    const where = vi.fn().mockReturnValue({ limit });
    return { from: vi.fn().mockReturnValue({ where }) };
  }

  it("returns 204 when swim is deleted", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach)) // coachRouter requireUser (once)
      .mockReturnValueOnce(swimmerExistsSelect(true))
      .mockReturnValueOnce(swimByIdSelect({ id: SWIM_ID, swimmerId: SWIMMER_ID }));
    mockDbDelete.mockReturnValue({ where: vi.fn().mockResolvedValue([]) });

    const res = await request(app)
      .delete(`/coach/swimmers/${SWIMMER_ID}/meet-swims/${SWIM_ID}`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(204);
  });

  it("returns 404 when swimmer not found", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach)) // coachRouter requireUser (once)
      .mockReturnValueOnce(swimmerExistsSelect(false));

    const res = await request(app)
      .delete(`/coach/swimmers/${SWIMMER_ID}/meet-swims/${SWIM_ID}`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(404);
  });

  it("returns 404 when swim not found", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach)) // coachRouter requireUser (once)
      .mockReturnValueOnce(swimmerExistsSelect(true))
      .mockReturnValueOnce(swimByIdSelect(null));

    const res = await request(app)
      .delete(`/coach/swimmers/${SWIMMER_ID}/meet-swims/${SWIM_ID}`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(404);
  });

  it("returns 404 when swim belongs to a different swimmer", async () => {
    authAs(profileCoach);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(profileCoach)) // coachRouter requireUser (once)
      .mockReturnValueOnce(swimmerExistsSelect(true))
      .mockReturnValueOnce(swimByIdSelect({ id: SWIM_ID, swimmerId: "xxxxxxxx-0000-0000-0000-000000000099" }));

    const res = await request(app)
      .delete(`/coach/swimmers/${SWIMMER_ID}/meet-swims/${SWIM_ID}`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(404);
  });
});
