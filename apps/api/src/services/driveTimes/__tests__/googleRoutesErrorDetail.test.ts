// Guards the non-2xx + non-array-response branches of the Google Routes
// client: the failure `detail` must carry Google's error.status +
// error.message so operators can diagnose Routes API problems (API not
// enabled, billing not configured, key restrictions, bad field mask)
// without having to reproduce the request. Pre-fix the client returned
// just "HTTP 403" and the real reason was lost.

import { afterEach, describe, expect, it, vi } from "vitest";

import { createGoogleRoutesDriveTimeService } from "../googleRoutes";

const FAKE_KEY = "x".repeat(40);

const WAYPOINT_A = { id: "a", address: "1 Any St" };
const WAYPOINT_B = { id: "b", address: "2 Any St" };

afterEach(() => {
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("Google Routes client — surfaces the actual error", () => {
  it("includes Google's error.status + error.message on a 403 (API disabled, key restricted, etc.)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: 403,
            status: "PERMISSION_DENIED",
            message:
              "Routes API has not been used in project 12345 before or it is disabled.",
          },
        },
        403,
      ),
    );
    const service = createGoogleRoutesDriveTimeService(FAKE_KEY);
    const result = await service.computeMatrix([WAYPOINT_A], [WAYPOINT_B]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.reason).toBe("non_2xx");
    expect(result.failure.detail).toContain("HTTP 403");
    expect(result.failure.detail).toContain("PERMISSION_DENIED");
    expect(result.failure.detail).toContain("Routes API has not been used");
  });

  it("includes Google's error.message on a 400 (bad field mask, bad request shape)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: 400,
            status: "INVALID_ARGUMENT",
            message: "Invalid field mask: unknown field 'bogus'.",
          },
        },
        400,
      ),
    );
    const service = createGoogleRoutesDriveTimeService(FAKE_KEY);
    const result = await service.computeMatrix([WAYPOINT_A], [WAYPOINT_B]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.detail).toContain("INVALID_ARGUMENT");
    expect(result.failure.detail).toContain("Invalid field mask");
  });

  it("falls back to the raw body when the error isn't JSON-shaped", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("Internal Server Error — gateway down", {
        status: 500,
        headers: { "content-type": "text/plain" },
      }),
    );
    const service = createGoogleRoutesDriveTimeService(FAKE_KEY);
    const result = await service.computeMatrix([WAYPOINT_A], [WAYPOINT_B]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.detail).toContain("HTTP 500");
    expect(result.failure.detail).toContain("gateway down");
  });

  it("truncates very long error bodies so logs stay readable", async () => {
    const huge = "x".repeat(2000);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(huge, {
        status: 500,
        headers: { "content-type": "text/plain" },
      }),
    );
    const service = createGoogleRoutesDriveTimeService(FAKE_KEY);
    const result = await service.computeMatrix([WAYPOINT_A], [WAYPOINT_B]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    // ~500 chars of body + "HTTP 500: " + ellipsis — give headroom for
    // the prefix. Still much smaller than the raw 2000-char body.
    expect(result.failure.detail.length).toBeLessThan(600);
    expect(result.failure.detail.endsWith("…")).toBe(true);
  });

  it("reports the response shape when the API returns a non-array body on 200 (error envelope)", async () => {
    // Pre-fix: this silently returned `cells: []` and the caller treated
    // it as "no routes", masking misconfigurations that let 200s through
    // with wrong shapes.
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse(
        {
          error: {
            code: 400,
            status: "FAILED_PRECONDITION",
            message: "Billing has not been enabled.",
          },
        },
        200,
      ),
    );
    const service = createGoogleRoutesDriveTimeService(FAKE_KEY);
    const result = await service.computeMatrix([WAYPOINT_A], [WAYPOINT_B]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.reason).toBe("parse");
    expect(result.failure.detail).toContain("FAILED_PRECONDITION");
    expect(result.failure.detail).toContain("Billing has not been enabled");
  });
});
