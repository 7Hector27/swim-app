import { vi, describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import pino from "pino";

const COACH_PROFILE_ID = "aaaaaaaa-0000-0000-0000-000000000001";
const HOUSEHOLD_A_ID = "ffffffff-0000-0000-0000-000000000010";
const HOUSEHOLD_UNKNOWN_ID = "ffffffff-0000-0000-0000-000000000099";
const POOL_A_ID = "cccccccc-0000-0000-0000-000000000001";
const POOL_B_ID = "cccccccc-0000-0000-0000-000000000002";
const LESSON_ID = "11111111-0000-0000-0000-000000000001";
const SWIMMER_ID = "22222222-0000-0000-0000-000000000001";

const now = new Date("2026-01-01T00:00:00.000Z");
const futureLessonStart = new Date("2026-06-01T17:00:00.000Z");

// ── Mocks ─────────────────────────────────────────────────────────────────────

const {
  mockGetUser,
  mockDbSelect,
  mockDbTransaction,
  mockResolveDriveTimes,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockDbSelect: vi.fn(),
  mockDbTransaction: vi.fn(),
  mockResolveDriveTimes: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({
  supabase: { auth: { getUser: mockGetUser } },
}));

vi.mock("../db/client", () => ({
  db: {
    select: mockDbSelect,
    transaction: mockDbTransaction,
  },
}));

// Drive-time recompute is a post-tx side effect (ADR 044) — stub it out so
// the unit test doesn't need to mock the Google client or extra db.select
// calls the real recompute makes.
vi.mock("../services/driveTimes/compute", () => ({
  recomputePoolDriveTimes: vi.fn().mockResolvedValue({ computed: false }),
  recomputeAllPoolDriveTimes: vi.fn().mockResolvedValue({ computed: false, cellCount: 0 }),
}));

// Drive-time-from-default-pool resolver reads pools + closures + drive-
// time matrix under the hood; the GET /home-pools route calls it so the
// family page gets "N min from <pool>" alongside the rows. Stub it here
// so the unit test doesn't need to chain the extra db.select mocks.
vi.mock("../services/driveTimes/fromDefaultPool", () => ({
  resolveDriveTimesFromDefaultPool: mockResolveDriveTimes,
}));

import { createApp } from "../app";

const logger = pino({ level: "silent" });
const app = createApp(logger);

// ── Fixtures ──────────────────────────────────────────────────────────────────

const coachProfile = {
  id: COACH_PROFILE_ID,
  role: "coach" as const,
  fullName: "Coach Jason",
  phone: null,
  ageAttestedAt: now,
  disabledAt: null,
  createdAt: now,
  updatedAt: now,
};

const homePoolRowA = {
  id: POOL_A_ID,
  name: "Altair community pool",
  address: "123 Main St",
  city: "Irvine",
  state: "CA",
  zip: "92618",
  householdId: HOUSEHOLD_A_ID,
  isActive: true,
  priority: 999,
  isDefaultHomePool: false,
  createdAt: now,
  updatedAt: now,
};

const homePoolRowB = {
  ...homePoolRowA,
  id: POOL_B_ID,
  name: "Raven Creek",
  address: "15521 Valley Oak Dr",
  zip: "92618",
};

function authAs(profile: { id: string }) {
  mockGetUser.mockResolvedValue({
    data: { user: { id: profile.id, email: "coach@example.com", email_confirmed_at: now.toISOString() } },
    error: null,
  });
}

function requireUserSelect(profile: unknown) {
  const where = vi.fn().mockResolvedValue([profile]);
  return { from: vi.fn().mockReturnValue({ where }) };
}

function householdExistsSelect(found: boolean) {
  const rows = found ? [{ id: HOUSEHOLD_A_ID }] : [];
  const limit = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ limit });
  return { from: vi.fn().mockReturnValue({ where }) };
}

function listHomePoolsSelect(rows: unknown[]) {
  const orderBy = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ orderBy });
  return { from: vi.fn().mockReturnValue({ where }) };
}

interface CapturedTxOps {
  updateCalls: Array<{ set: Record<string, unknown> }>;
  insertCalls: Array<{ values: Record<string, unknown> }>;
}

function captureTx(ops: {
  existingRow?: Record<string, unknown> | null;
  blockingLessons?: Array<{ lessonId: string; startsAt: Date; status: string }>;
  blockingSwimmers?: Array<{ lessonId: string; firstName: string }>;
  insertedRow?: Record<string, unknown>;
  updatedRow?: Record<string, unknown>;
}): CapturedTxOps {
  const captured: CapturedTxOps = { updateCalls: [], insertCalls: [] };

  mockDbTransaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) => {
    let selectCallIndex = 0;

    const tx = {
      execute: vi.fn().mockResolvedValue(undefined),
      select: vi.fn().mockImplementation(() => {
        // Sequence of selects in the handlers:
        //   PATCH: existingRow
        //   DELETE: existingRow, blockingLessons, blockingSwimmers
        const callIndex = selectCallIndex++;
        return {
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue(
                callIndex === 0 && ops.existingRow !== undefined
                  ? ops.existingRow !== null ? [ops.existingRow] : []
                  : [],
              ),
              orderBy: vi.fn().mockResolvedValue(
                callIndex === 1 ? ops.blockingLessons ?? [] : [],
              ),
            }),
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue(ops.blockingSwimmers ?? []),
            }),
          }),
        };
      }),
      update: vi.fn().mockImplementation(() => {
        return {
          set: vi.fn().mockImplementation((patch: Record<string, unknown>) => {
            captured.updateCalls.push({ set: patch });
            return {
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue(
                  ops.updatedRow ? [ops.updatedRow] : [],
                ),
              }),
            };
          }),
        };
      }),
      insert: vi.fn().mockImplementation(() => {
        return {
          values: vi.fn().mockImplementation((values: Record<string, unknown>) => {
            captured.insertCalls.push({ values });
            return {
              returning: vi.fn().mockResolvedValue(
                ops.insertedRow ? [ops.insertedRow] : [],
              ),
            };
          }),
        };
      }),
    };

    return callback(tx);
  });

  return captured;
}

beforeEach(() => {
  vi.resetAllMocks();
  // Drive-time resolver is called from GET /home-pools; default to
  // "no drive times known" so every test doesn't have to re-seed it.
  mockResolveDriveTimes.mockResolvedValue(new Map());
});

// ── GET /coach/households/:id/home-pools ─────────────────────────────────────

describe("GET /coach/households/:id/home-pools", () => {
  it("returns the household's home pools (active + hidden)", async () => {
    authAs(coachProfile);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(coachProfile))
      .mockReturnValueOnce(householdExistsSelect(true))
      .mockReturnValueOnce(listHomePoolsSelect([homePoolRowA, homePoolRowB]));

    const res = await request(app)
      .get(`/coach/households/${HOUSEHOLD_A_ID}/home-pools`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(2);
    expect(res.body[0]).toMatchObject({ id: POOL_A_ID, isHomePool: true });
    expect(res.body[1]).toMatchObject({ id: POOL_B_ID, isHomePool: true });
  });

  it("returns 404 when the household does not exist", async () => {
    authAs(coachProfile);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(coachProfile))
      .mockReturnValueOnce(householdExistsSelect(false));

    const res = await request(app)
      .get(`/coach/households/${HOUSEHOLD_UNKNOWN_ID}/home-pools`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(404);
  });
});

// ── POST /coach/households/:id/home-pools ────────────────────────────────────

describe("POST /coach/households/:id/home-pools", () => {
  it("creates a home pool and returns 201", async () => {
    authAs(coachProfile);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(coachProfile))
      .mockReturnValueOnce(householdExistsSelect(true));
    const captured = captureTx({ insertedRow: homePoolRowA });

    const res = await request(app)
      .post(`/coach/households/${HOUSEHOLD_A_ID}/home-pools`)
      .set("Authorization", "Bearer token")
      .send({
        name: "Altair community pool",
        address: "123 Main St",
        city: "Irvine",
        state: "CA",
        zip: "92618",
        isDefault: false,
      });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: POOL_A_ID, isHomePool: true });
    expect(captured.insertCalls.length).toBeGreaterThanOrEqual(1);
    // Audit row + pool row inserted
    expect(captured.insertCalls.length).toBe(2);
    expect(captured.insertCalls[0]?.values).toMatchObject({
      householdId: HOUSEHOLD_A_ID,
      isDefaultHomePool: false,
    });
  });

  it("flips previous default off when creating a new default (same txn)", async () => {
    authAs(coachProfile);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(coachProfile))
      .mockReturnValueOnce(householdExistsSelect(true));
    const defaultRow = { ...homePoolRowA, isDefaultHomePool: true };
    const captured = captureTx({ insertedRow: defaultRow });

    const res = await request(app)
      .post(`/coach/households/${HOUSEHOLD_A_ID}/home-pools`)
      .set("Authorization", "Bearer token")
      .send({
        name: "Altair community pool",
        address: "123 Main St",
        city: "Irvine",
        state: "CA",
        zip: "92618",
        isDefault: true,
      });

    expect(res.status).toBe(201);
    expect(res.body.isDefaultHomePool).toBe(true);
    // Update call clearing prior default flag happens before the insert.
    expect(captured.updateCalls[0]?.set).toMatchObject({ isDefaultHomePool: false });
  });

  it("returns 404 for an unknown household", async () => {
    authAs(coachProfile);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(coachProfile))
      .mockReturnValueOnce(householdExistsSelect(false));

    const res = await request(app)
      .post(`/coach/households/${HOUSEHOLD_UNKNOWN_ID}/home-pools`)
      .set("Authorization", "Bearer token")
      .send({
        name: "Pool",
        address: "1 St",
        city: "Irvine",
        state: "CA",
        zip: "92618",
      });

    expect(res.status).toBe(404);
  });
});

// ── PATCH /coach/households/:id/home-pools/:poolId ───────────────────────────

describe("PATCH /coach/households/:id/home-pools/:poolId", () => {
  it("rejects isActive in the body so hide/unhide can't bypass their dedicated routes", async () => {
    authAs(coachProfile);
    mockDbSelect.mockReturnValueOnce(requireUserSelect(coachProfile));

    const res = await request(app)
      .patch(`/coach/households/${HOUSEHOLD_A_ID}/home-pools/${POOL_A_ID}`)
      .set("Authorization", "Bearer token")
      .send({ isActive: false });

    expect(res.status).toBe(422);
  });
});

// ── POST /coach/households/:id/home-pools/:poolId/unhide ─────────────────────

describe("POST /coach/households/:id/home-pools/:poolId/unhide", () => {
  it("flips is_active back to true and returns the row", async () => {
    authAs(coachProfile);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(coachProfile))
      .mockReturnValueOnce(householdExistsSelect(true));
    const captured = captureTx({
      updatedRow: { ...homePoolRowA, isActive: true },
    });

    const res = await request(app)
      .post(`/coach/households/${HOUSEHOLD_A_ID}/home-pools/${POOL_A_ID}/unhide`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: POOL_A_ID, isActive: true });
    expect(captured.updateCalls[0]?.set).toMatchObject({ isActive: true });
    expect(captured.insertCalls[0]?.values).toMatchObject({
      action: "home_pool_unhidden",
    });
  });

  it("returns 404 when the household does not exist", async () => {
    authAs(coachProfile);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(coachProfile))
      .mockReturnValueOnce(householdExistsSelect(false));

    const res = await request(app)
      .post(`/coach/households/${HOUSEHOLD_UNKNOWN_ID}/home-pools/${POOL_A_ID}/unhide`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(404);
  });

  it("returns 404 when the pool does not belong to the household", async () => {
    authAs(coachProfile);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(coachProfile))
      .mockReturnValueOnce(householdExistsSelect(true));
    captureTx({});

    const res = await request(app)
      .post(`/coach/households/${HOUSEHOLD_A_ID}/home-pools/${POOL_A_ID}/unhide`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(404);
  });
});

// ── DELETE /coach/households/:id/home-pools/:poolId ──────────────────────────

describe("DELETE /coach/households/:id/home-pools/:poolId", () => {
  it("hides the pool and returns 204 when no upcoming lessons", async () => {
    authAs(coachProfile);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(coachProfile))
      .mockReturnValueOnce(householdExistsSelect(true));
    const captured = captureTx({
      existingRow: homePoolRowA,
      blockingLessons: [],
      blockingSwimmers: [],
    });

    const res = await request(app)
      .delete(`/coach/households/${HOUSEHOLD_A_ID}/home-pools/${POOL_A_ID}`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(204);
    expect(captured.updateCalls[0]?.set).toMatchObject({
      isActive: false,
      isDefaultHomePool: false,
    });
  });

  it("returns 409 with the blocking lessons when upcoming lessons exist", async () => {
    authAs(coachProfile);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(coachProfile))
      .mockReturnValueOnce(householdExistsSelect(true));
    const captured = captureTx({
      existingRow: homePoolRowA,
      blockingLessons: [{ lessonId: LESSON_ID, startsAt: futureLessonStart, status: "approved" }],
      blockingSwimmers: [{ lessonId: LESSON_ID, firstName: "Shaan" }],
    });

    const res = await request(app)
      .delete(`/coach/households/${HOUSEHOLD_A_ID}/home-pools/${POOL_A_ID}`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("home_pool_hide_blocked");
    expect(res.body.lessons).toHaveLength(1);
    expect(res.body.lessons[0]).toMatchObject({
      lessonId: LESSON_ID,
      swimmerFirstNames: ["Shaan"],
    });
    // No update should have run — the hide rolled back.
    expect(captured.updateCalls.filter((call) => "isActive" in call.set)).toHaveLength(0);
    // SWIMMER_ID is referenced only to anchor the fixture to the import list.
    expect(SWIMMER_ID).toBeDefined();
  });

  it("returns 404 when the pool does not belong to the household", async () => {
    authAs(coachProfile);
    mockDbSelect
      .mockReturnValueOnce(requireUserSelect(coachProfile))
      .mockReturnValueOnce(householdExistsSelect(true));
    captureTx({ existingRow: null });

    const res = await request(app)
      .delete(`/coach/households/${HOUSEHOLD_A_ID}/home-pools/${POOL_A_ID}`)
      .set("Authorization", "Bearer token");

    expect(res.status).toBe(404);
  });
});
