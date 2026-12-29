import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetSession, mockFetch, mockFetchCoachBatch, mockRevalidatePath } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockFetch: vi.fn(),
  mockFetchCoachBatch: vi.fn(),
  mockRevalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mockRevalidatePath }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getSession: mockGetSession } }),
}));
vi.mock("@/lib/api/lessons", () => ({ fetchCoachBatch: mockFetchCoachBatch }));

import {
  approveAllAction,
  cancelAllAction,
  declineAllAction,
} from "../content/CoachBatchDetailContent/actions";

const BATCH_ID = "aaaaaaaa-0000-4000-8000-000000000001";
const IDLE = { status: "idle" } as const;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", mockFetch);
  mockGetSession.mockResolvedValue({ data: { session: { access_token: "token" } } });
  mockFetchCoachBatch.mockResolvedValue({
    ok: true,
    batch: {
      lessons: [
        { id: "one", status: "pending" },
        { id: "two", status: "approved" },
        { id: "three", status: "pending" },
      ],
    },
  });
});

function requestedUrls(): string[] {
  return mockFetch.mock.calls.map((call) => String(call[0]));
}

describe("approveAllAction", () => {
  it("uses the approve-pending endpoint and refreshes the batch page", async () => {
    mockFetch.mockResolvedValue({ ok: true, status: 200 });
    const result = await approveAllAction(BATCH_ID, IDLE, new FormData());
    expect(result).toEqual({ status: "success" });
    expect(requestedUrls()[0]).toContain(`/coach/lessons/batch/${BATCH_ID}/approve-pending`);
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/coach/batches/${BATCH_ID}`);
  });
});

describe("declineAllAction", () => {
  it("declines only the pending lessons and passes the reason along", async () => {
    mockFetch.mockResolvedValue({ ok: true });
    const formData = new FormData();
    formData.set("reason", "Pool closed");
    const result = await declineAllAction(BATCH_ID, IDLE, formData);
    expect(result).toEqual({ status: "success" });
    expect(requestedUrls()).toEqual([
      expect.stringContaining("/coach/lessons/one/decline"),
      expect.stringContaining("/coach/lessons/three/decline"),
    ]);
    expect(JSON.parse(mockFetch.mock.calls[0]![1].body)).toEqual({ reason: "Pool closed" });
  });

  it("reports how many failed and still refreshes", async () => {
    mockFetch.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false });
    const result = await declineAllAction(BATCH_ID, IDLE, new FormData());
    expect(result).toEqual({
      status: "error",
      message: "Could not decline 1 of 2 requests. Please try again.",
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/coach/batches/${BATCH_ID}`);
  });
});

describe("cancelAllAction", () => {
  it("calls the coach batch endpoint", async () => {
    mockFetch.mockResolvedValue({ status: 200 });
    const result = await cancelAllAction(BATCH_ID, IDLE, new FormData());
    expect(result).toEqual({ status: "success" });
    expect(requestedUrls()[0]).toContain(`/coach/batches/${BATCH_ID}/remaining`);
    expect(mockFetch.mock.calls[0]![1].method).toBe("DELETE");
  });

  it("explains a 409", async () => {
    mockFetch.mockResolvedValue({ status: 409 });
    const result = await cancelAllAction(BATCH_ID, IDLE, new FormData());
    expect(result).toEqual({ status: "error", message: "No upcoming lessons left to cancel." });
  });

  it("does not call the API without a session", async () => {
    mockGetSession.mockResolvedValue({ data: { session: null } });
    const result = await cancelAllAction(BATCH_ID, IDLE, new FormData());
    expect(result.status).toBe("error");
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
