import { vi, describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import pino from "pino";

const PARENT_ID = "bbbbbbbb-0000-0000-0000-000000000002";
const SWIMMER_ID = "cccccccc-0000-0000-0000-000000000003";
const HOUSEHOLD_ID = "hhhhhhhh-0000-0000-0000-000000000004";

const now = new Date("2025-06-01T10:00:00.000Z");

const { mockGetUser, mockDbSelect, mockComputeSwimmerProgress } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockDbSelect: vi.fn(),
  mockComputeSwimmerProgress: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({
  supabase: { auth: { getUser: mockGetUser } },
}));

vi.mock("../db/client", () => ({
  db: {
    select: mockDbSelect,
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    transaction: vi.fn(),
  },
}));

vi.mock("../lib/progressCalculation", () => ({
  computeSwimmerProgress: mockComputeSwimmerProgress,
}));

import { createApp } from "../app";

const logger = pino({ level: "silent" });
const app = createApp(logger);

const profileParent = {
  id: PARENT_ID,
  role: "parent" as const,
  fullName: "Parent A",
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

function householdMemberSelect(householdId: string, role: string) {
  const limit = vi.fn().mockResolvedValue([{ householdId, role }]);
  const where = vi.fn().mockReturnValue({ limit });
  return { from: vi.fn().mockReturnValue({ where }) };
}

function householdSwimmerSelect(swimmerId: string) {
  const limit = vi.fn().mockResolvedValue([{ id: swimmerId }]);
  const where = vi.fn().mockReturnValue({ limit });
  return { from: vi.fn().mockReturnValue({ where }) };
}

const emptyProgressResult = {
  skills: [],
  startProgress: [],
  headPositionOverall: null,
  coachingPriorities: [],
};

// The newest coaching priority: .select().from().leftJoin().where().orderBy().limit(1)
function latestPrioritySelect(rows: unknown[]) {
  const limit = vi.fn().mockResolvedValue(rows);
  const orderBy = vi.fn().mockReturnValue({ limit });
  const where = vi.fn().mockReturnValue({ orderBy });
  const leftJoin = vi.fn().mockReturnValue({ where });
  return { from: vi.fn().mockReturnValue({ leftJoin }) };
}

function getProgress(latestPriorityRows: unknown[]) {
  authAs(profileParent);
  mockComputeSwimmerProgress.mockResolvedValue(emptyProgressResult);
  mockDbSelect
    .mockReturnValueOnce(requireUserSelect(profileParent))
    .mockReturnValueOnce(householdMemberSelect(HOUSEHOLD_ID, "owner"))
    .mockReturnValueOnce(householdSwimmerSelect(SWIMMER_ID))
    // No skills, so the descriptors query is skipped.
    .mockReturnValueOnce(latestPrioritySelect(latestPriorityRows));
  return request(app).get(`/swimmers/${SWIMMER_ID}/progress`).set("Authorization", "Bearer token");
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("GET /swimmers/:id/progress (parent)", () => {
  it("returns 401 when unauthenticated", async () => {
    const res = await request(app).get(`/swimmers/${SWIMMER_ID}/progress`);
    expect(res.status).toBe(401);
  });

  // Fully voided evaluations are left out by the query. The leak test checks
  // that against a real database.
  it("has no priority when the swimmer has none", async () => {
    const res = await getProgress([]);
    expect(res.status).toBe(200);
    expect(res.body.latestCoachingPriority).toBeNull();
  });

  it("sends only the newest priority, with the coach's first name", async () => {
    const res = await getProgress([
      {
        sessionDate: "2025-06-10",
        coachingPriority: "Rotate the hips more",
        coachFullName: "Jason Riley",
      },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.latestCoachingPriority).toEqual({
      text: "Rotate the hips more",
      sessionDate: "2025-06-10",
      coachFirstName: "Jason",
    });
    expect(res.body).not.toHaveProperty("latestCoachingNotes");
  });
});
